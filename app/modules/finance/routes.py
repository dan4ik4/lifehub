import re
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from uuid import UUID
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, Query
from fastapi.encoders import jsonable_encoder
from sqlalchemy import select, func
from app.core.database import utcnow
from app.core.dependencies import get_db
from app.core.errors import AppError
from app.core.owned import lock_user, owned, record, require_module
from app.core.resource_api import add_resource
from app.modules.auth.dependencies import get_current_user
from app.modules.planning.dependencies import EntitlementService
from app.modules.finance.models import Transaction, Budget, Subscription, Savings, FinancialGoal, Debt, DebtPayment
from app.modules.finance.recurring import next_payment
from app.modules.finance.review import invalidate as invalidate_review
from app.modules.finance.schemas import (
    TransactionInput,
    BudgetInput,
    BudgetCopy,
    SubscriptionInput,
    SavingsInput,
    FinancialGoalInput,
    DebtInput,
    PaymentInput,
)

router = APIRouter(prefix="/api/v1/finance", tags=["finance"])
BASE_CATEGORIES = ["food", "transport", "home", "health", "leisure", "other", "income"]


def member(user=Depends(get_current_user)):
    return require_module(user, "finance")


def today(user):
    return utcnow().astimezone(ZoneInfo(user.timezone)).date()


def transaction_valid(db, user, values, item):
    if values["day"] > today(user):
        raise AppError(422, "invalid_date", "Record actual transactions; use planning for future payments")
    if values["category"] not in BASE_CATEGORIES:
        EntitlementService.require_pro(user)


def budget_valid(db, user, values, item):
    query = select(Budget.id).where(
        Budget.user_id == user.id,
        Budget.deleted_at.is_(None),
        Budget.month == values["month"],
        Budget.category == values["category"],
        Budget.currency == values["currency"],
    )
    if item:
        query = query.where(Budget.id != item.id)
    if db.scalar(query):
        raise AppError(409, "duplicate_budget", "A budget already exists for this category, month and currency")


def debt_valid(db, user, values, item):
    if item:
        paid = db.scalar(
            select(func.coalesce(func.sum(DebtPayment.amount), 0)).where(
                DebtPayment.debt_id == item.id, DebtPayment.deleted_at.is_(None)
            )
        )
        if paid and (values["currency"] != item.currency or values["direction"] != item.direction):
            raise AppError(409, "debt_has_payments", "Currency and direction cannot change after a payment")
        if values["amount"] < paid:
            raise AppError(422, "invalid_amount", "Debt cannot be smaller than recorded payments")


@router.get("/categories")
def categories(user=Depends(member), db=Depends(get_db)):
    custom = (
        list(
            db.scalars(
                select(Transaction.category)
                .where(Transaction.user_id == user.id, Transaction.deleted_at.is_(None))
                .distinct()
            )
        )
        if EntitlementService.is_pro(user)
        else []
    )
    return {"items": sorted(set(BASE_CATEGORIES + custom))}


@router.get("/transaction-history")
def transaction_history(
    month: str = Query(pattern=r"^[1-8][0-9]{3}-(0[1-9]|1[0-2])$"),
    currency: str = Query(pattern=r"^[A-Z]{3}$"),
    category: str | None = Query(None, max_length=100),
    kind: str | None = Query(None, pattern=r"^(income|expense)$"),
    q: str | None = Query(None, max_length=120),
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    user=Depends(member),
    db=Depends(get_db),
):
    start = date.fromisoformat(month + "-01")
    end = (start.replace(day=28) + timedelta(days=4)).replace(day=1)
    query = select(Transaction).where(
        Transaction.user_id == user.id, Transaction.deleted_at.is_(None),
        Transaction.day >= start, Transaction.day < end, Transaction.currency == currency,
    )
    if category:
        query = query.where(Transaction.category == category)
    if kind:
        query = query.where(Transaction.kind == kind)
    if q and q.strip():
        value = q.strip()
        threshold = re.fullmatch(r"([<>])\s*(\d{1,14}(?:[.,]\d{1,2})?)", value, re.ASCII)
        if threshold:
            amount = Decimal(threshold[2].replace(",", "."))
            query = query.where(Transaction.amount > amount if threshold[1] == ">" else Transaction.amount < amount)
        else:
            pattern = "%" + value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
            query = query.where(Transaction.title.ilike(pattern, escape="\\") | Transaction.category.ilike(pattern, escape="\\"))
    rows = db.scalars(query.order_by(Transaction.day.desc(), Transaction.created_at.desc(), Transaction.id)
        .offset(offset).limit(limit + 1)).all()
    return {"items": [record(row) for row in rows[:limit]], "has_more": len(rows) > limit}


@router.post("/budgets/copy")
def copy_budgets(body: BudgetCopy, user=Depends(member), db=Depends(get_db)):
    EntitlementService.require_pro(user)
    lock_user(db, user)
    previous = (date.fromisoformat(body.month + "-01") - timedelta(days=1)).strftime("%Y-%m")
    budgets = db.scalars(select(Budget).where(
        Budget.user_id == user.id, Budget.deleted_at.is_(None), Budget.currency == body.currency,
        Budget.month.in_([previous, body.month]),
    )).all()
    current_categories = {row.category for row in budgets if row.month == body.month}
    new = [Budget(user_id=user.id, month=body.month, category=row.category, currency=row.currency, amount=row.amount)
           for row in budgets if row.month == previous and row.category not in current_categories]
    db.add_all(new)
    if new:
        invalidate_review(db, user)
    db.commit()
    return {"copied": len(new)}


@router.get("/overview")
def overview(
    month: str = Query(pattern=r"^[1-8][0-9]{3}-(0[1-9]|1[0-2])$"),
    currency: str = Query(pattern=r"^[A-Z]{3}$"),
    dashboard: bool = False,
    user=Depends(member),
    db=Depends(get_db),
):
    start = date.fromisoformat(month + "-01")
    end = (start.replace(day=28) + timedelta(days=4)).replace(day=1)
    query = (
        select(Transaction.kind, Transaction.category, func.sum(Transaction.amount))
        .where(
            Transaction.user_id == user.id,
            Transaction.deleted_at.is_(None),
            Transaction.currency == currency,
            Transaction.day >= start,
            Transaction.day < end,
        )
        .group_by(Transaction.kind, Transaction.category)
    )
    totals = defaultdict(Decimal)
    spent = defaultdict(Decimal)
    days = defaultdict(lambda: {"balance": Decimal(0), "expense": Decimal(0)})
    if dashboard:
        query = query.add_columns(Transaction.day).group_by(Transaction.day)
    for kind, category, value, *day in db.execute(query):
        totals[kind] += value
        if kind == "expense":
            spent[category] += value
        if day:
            daily = days[day[0]]
            daily["balance"] += value if kind == "income" else -value
            if kind == "expense":
                daily["expense"] += value
    result = {
        "month": month,
        "currency": currency,
        "income": totals["income"],
        "expense": totals["expense"],
        "balance": totals["income"] - totals["expense"],
        "categories": [{"category": category, "amount": value} for category, value in spent.items()],
    }
    if dashboard:
        result["days"] = [{"day": day, **values} for day, values in sorted(days.items())]
    if EntitlementService.is_pro(user):
        budgets = db.scalars(
            select(Budget).where(
                Budget.user_id == user.id,
                Budget.deleted_at.is_(None),
                Budget.month == month,
                Budget.currency == currency,
            )
        ).all()
        result["budgets"] = [
            {
                **record(b),
                "spent": spent.get(b.category, 0),
                "remaining": b.amount - spent.get(b.category, 0),
                "percent": round(100 * spent.get(b.category, 0) / b.amount),
            }
            for b in budgets
        ]
        if dashboard:
            current_day = today(user)
            if budgets and start <= current_day < end:
                remaining = sum((budget.amount - spent[budget.category] for budget in budgets), Decimal(0))
                result["budget_per_day"] = (max(Decimal(0), remaining) / (end - current_day).days).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP,
                )
            result["subscriptions"] = subscription_dashboard(db, user, currency, current_day)
        savings = db.scalar(
            select(func.coalesce(func.sum(Savings.amount), 0)).where(
                Savings.user_id == user.id, Savings.deleted_at.is_(None), Savings.currency == currency
            )
        )
        net = savings
        for debt in db.scalars(
            select(Debt).where(
                Debt.user_id == user.id, Debt.deleted_at.is_(None), Debt.status == "active", Debt.currency == currency
            )
        ):
            paid = db.scalar(
                select(func.coalesce(func.sum(DebtPayment.amount), 0)).where(
                    DebtPayment.debt_id == debt.id, DebtPayment.deleted_at.is_(None)
                )
            )
            net += (debt.amount - paid) * (1 if debt.direction == "owed_to_me" else -1)
        result["net_worth"] = net
    return jsonable_encoder(result, custom_encoder={Decimal: str})


def subscription_dashboard(db, user, currency, day):
    subscriptions = db.scalars(select(Subscription).where(
        Subscription.user_id == user.id, Subscription.deleted_at.is_(None), Subscription.currency == currency,
    )).all()
    # Annualize first so weekly and yearly charges use the same monthly basis.
    periods_per_year = {"weekly": 52, "monthly": 12, "yearly": 1}
    annual_costs = [subscription.amount * periods_per_year[subscription.period] for subscription in subscriptions]
    scheduled = sorted((next_payment(item, day), item.title, item.id, item.amount) for item in subscriptions)
    upcoming = [payment for payment in scheduled if payment[0] < day + timedelta(days=7)]
    return {
        "count": len(subscriptions),
        "monthly_total": (sum(annual_costs, Decimal(0)) / 12).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
        "monthly_costs": [(cost / 12).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                          for cost in sorted(annual_costs, reverse=True)[:5]],
        "next_due": scheduled[0][0] if scheduled else None,
        "upcoming_total": sum((amount for _, _, _, amount in upcoming), Decimal(0)),
        "upcoming": [{"day": date, "title": title, "id": item_id, "amount": amount}
                     for date, title, item_id, amount in upcoming[:4]],
    }


@router.post("/debts/{debt_id}/payments", status_code=201)
def pay(debt_id: UUID, body: PaymentInput, user=Depends(member), db=Depends(get_db)):
    EntitlementService.require_pro(user)
    debt = owned(db, Debt, user, debt_id, body.version)
    if debt.status != "active":
        raise AppError(409, "debt_archived", "Restore the debt first")
    if body.day > today(user):
        raise AppError(422, "invalid_date", "Payment must not be in the future")
    paid = db.scalar(
        select(func.coalesce(func.sum(DebtPayment.amount), 0)).where(
            DebtPayment.debt_id == debt.id, DebtPayment.deleted_at.is_(None)
        )
    )
    if paid + body.amount > debt.amount:
        raise AppError(422, "payment_exceeds_debt", "Payment exceeds the outstanding balance")
    item = DebtPayment(user_id=user.id, debt_id=debt.id, day=body.day, amount=body.amount)
    db.add(item)
    debt.updated_at = utcnow()
    if paid + body.amount == debt.amount:
        debt.status = "archived"
    db.commit()
    return {"payment": record(item), "debt": record(debt), "remaining": str(debt.amount - paid - body.amount)}


@router.get("/debts/{debt_id}/payments")
def payments(debt_id: UUID, user=Depends(member), db=Depends(get_db)):
    EntitlementService.require_pro(user)
    debt = owned(db, Debt, user, debt_id)
    items = db.scalars(
        select(DebtPayment)
        .where(DebtPayment.debt_id == debt.id, DebtPayment.deleted_at.is_(None))
        .order_by(DebtPayment.day)
    ).all()
    return {
        "items": [record(p) for p in items],
        "remaining": str(debt.amount - sum((p.amount for p in items), Decimal(0))),
    }


from app.modules.finance.models import SavingsHistory


def record_savings_history(db, user, item, previous):
    if previous and Decimal(previous["amount"]) == item.amount and previous["currency"] == item.currency:
        return
    db.add(
        SavingsHistory(
            user_id=user.id,
            savings_id=item.id,
            amount=item.amount,
            currency=item.currency,
            previous_amount=Decimal(previous["amount"]) if previous else None,
            previous_currency=previous["currency"] if previous else None,
        )
    )


@router.get("/savings/{savings_id}/history")
def savings_history(savings_id: UUID, offset: int = Query(0, ge=0), user=Depends(member), db=Depends(get_db)):
    EntitlementService.require_pro(user)
    owned(db, Savings, user, savings_id)
    rows = db.scalars(
        select(SavingsHistory)
        .where(SavingsHistory.savings_id == savings_id, SavingsHistory.user_id == user.id)
        .order_by(SavingsHistory.created_at.desc(), SavingsHistory.id)
        .offset(offset)
        .limit(101)
    ).all()
    return {"items": [record(r) for r in rows[:100]], "has_more": len(rows) > 100}


for path, model, schema, paid, validator in [
    ("/transactions", Transaction, TransactionInput, False, transaction_valid),
    ("/budgets", Budget, BudgetInput, True, budget_valid),
    ("/subscriptions", Subscription, SubscriptionInput, True, None),
    ("/savings", Savings, SavingsInput, True, None),
    ("/goals", FinancialGoal, FinancialGoalInput, True, None),
    ("/debts", Debt, DebtInput, True, debt_valid),
]:

    def serialize(item, user):
        result = record(item)
        if isinstance(item, Subscription):

            result["next_due"] = next_payment(item, today(user))
        if isinstance(item, FinancialGoal):
            from decimal import ROUND_CEILING

            day = today(user)
            months = max(
                1,
                (item.due_date.year - day.year) * 12 + item.due_date.month - day.month + (item.due_date.day >= day.day),
            )
            result["monthly_needed"] = str(
                (max(Decimal(0), item.target - item.saved) / months).quantize(Decimal(".01"), rounding=ROUND_CEILING)
            )
        return result

    add_resource(
        router,
        path,
        model,
        schema,
        "finance",
        pro_only=paid,
        validate=validator,
        serialize=serialize,
        after_write=record_savings_history if model is Savings else invalidate_review if model in (Transaction, Budget, Subscription) else None,
        after_delete=invalidate_review if model in (Transaction, Budget, Subscription) else None,
    )
