import { useEffect, useState } from 'react';
import { ArrowDownLeft, BusFront, ChevronDown, ChevronRight, CircleEllipsis, Heart, House,
  RefreshCw, Search, ShoppingCart, Smile, Sparkles, Wallet } from 'lucide-react';
import { LifeBars, LifeCard, LifeLink } from '../components/LifeCard';
import { OverviewWidgets, WidgetGroup } from '../components/OverviewWidgets';
import { api, errorMessage } from '../lib/api';
import { dayLabel, shiftDay, shiftMonth, todayKey } from '../lib/dates';
import { t } from '../lib/language';
import type { User } from '../lib/types';
import { financeCoverageKey, readFinanceCoverage } from './financeCoverage';
import { amount, isPro, text } from './recordPresentation';
import { currencyCodes } from './schema';
import type { Row } from './schema';
import './finance-dashboard.css';

type DayTotal = {day: string; expense: string; balance: string};
type BudgetTotal = {category: string; amount: string; spent: string};
type SubscriptionSummary = {
  count: number;
  monthly_total: string;
  monthly_costs: string[];
  next_due: string | null;
  upcoming_total: string;
  upcoming: {id: string; title: string; day: string; amount: string}[];
};
type Snapshot = {
  income: string; expense: string; balance: string;
  days: DayTotal[];
  categories: {category: string; amount: string}[];
  budgets?: BudgetTotal[];
  budget_per_day?: string;
  subscriptions?: SubscriptionSummary;
};

const categories = {
  food: {label: 'Еда', icon: ShoppingCart, tone: 'gold'},
  home: {label: 'Дом', icon: House, tone: 'indigo'},
  transport: {label: 'Транспорт', icon: BusFront, tone: 'brown'},
  leisure: {label: 'Досуг', icon: Smile, tone: 'green'},
  health: {label: 'Здоровье', icon: Heart, tone: 'brown'},
  other: {label: 'Другое', icon: CircleEllipsis, tone: 'green'},
  income: {label: 'Доход', icon: ArrowDownLeft, tone: 'green'},
} as const;

function categoryDisplay(key: string) {
  const known = Object.hasOwn(categories, key) ? categories[key as keyof typeof categories] : null;
  return known ? {...known, label: t(known.label)} : {...categories.other, label: key};
}

function money(value: string | undefined, currency: string, signed = false) {
  return value == null ? '—' : `${signed && Number(value) > 0 ? '+' : ''}${amount(value)} ${currency === 'PLN' ? 'zł' : currency}`;
}

export function FinanceCurrency({value, onChange}: {value: string; onChange: (value: string) => void}) {
  const primary = ['PLN', 'EUR', 'USD', 'UAH'];
  const other = currencyCodes(value).filter(code => !primary.includes(code));
  return <div className="finance-currency" role="group" aria-label={t('Валюта')}>
    {primary.map(code => <button key={code} type="button" aria-pressed={value === code} onClick={() => onChange(code)}>{code}</button>)}
    <span className="finance-other-currency" data-selected={!primary.includes(value) || undefined}>
      <select aria-label={t('Другие валюты')} value={primary.includes(value) ? '' : value} onChange={event => onChange(event.target.value)}>
        <option value="" disabled>…</option>
        {other.map(code => <option key={code}>{code}</option>)}
      </select>
      <ChevronDown size={12} aria-hidden="true"/>
    </span>
  </div>;
}

function ExpenseTrend({days, month, today}: {days: DayTotal[]; month: string; today: string}) {
  const expense = days.reduce((total, day) => total + Number(day.expense), 0);
  if (!expense) return <div className="finance-trend-placeholder" aria-hidden="true"/>;
  const end = month === today.slice(0, 7) ? today : shiftDay(shiftMonth(month + '-01', 1), -1);
  const cutoff = Number(end.slice(-2));
  const daily = new Map(days.map(day => [Number(day.day.slice(-2)), Number(day.expense)]));
  let running = 0;
  const points = Array.from({length: cutoff + 1}, (_, day) => {
    running += daily.get(day) ?? 0;
    return `${(day / cutoff) * 240},${46 - (running / expense) * 40}`;
  }).join(' ');
  return <svg className="finance-expense-trend" viewBox="0 0 240 52" role="img" aria-label={t('Расходы нарастающим итогом')}>
    <polyline points={points} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke"/>
  </svg>;
}

type OperationsProps = {
  filters: URLSearchParams;
  rows: Row[];
  loading: boolean;
  error: string;
  onFilter: (params: URLSearchParams) => void;
  onOpen: (row: Row) => void;
  onAdd: () => void;
  onRetry: () => void;
};

function FinanceOperations({filters, rows, loading, error, onFilter, onOpen, onAdd, onRetry, dayTotals, today, currency}: OperationsProps & {
  dayTotals: DayTotal[]; today: string; currency: string;
}) {
  const kind = filters.get('kind') ?? '';
  const query = filters.get('q') ?? '';
  const filtered = !!(kind || query || filters.get('category'));
  const filter = (name: string, value: string) => {
    const next = new URLSearchParams(filters);
    if (value) next.set(name, value); else next.delete(name);
    onFilter(next);
  };
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const day = text(row.day);
    const entries = groups.get(day) ?? [];
    entries.push(row);
    groups.set(day, entries);
  }
  return <LifeCard className="finance-operations">
    <header className="life-card-head finance-operations-heading">
      <h2>{t('Операции')}</h2>
      <div className="finance-operations-controls">
        <form key={query} role="search" onSubmit={event => {
          event.preventDefault();
          filter('q', String(new FormData(event.currentTarget).get('q') ?? '').trim());
        }}>
          <button type="submit" className="icon-button" aria-label={t('Найти')}><Search size={16}/></button>
          <input name="q" type="search" aria-label={t('Поиск операций')} defaultValue={query} maxLength={120} placeholder={t('Название или >100')}/>
        </form>
        <div className="finance-kind" role="group" aria-label={t('Тип')}>
          {[['', 'Все'], ['expense', 'Расходы'], ['income', 'Доходы']].map(([value, label]) =>
            <button type="button" key={value} aria-pressed={value === kind} onClick={() => filter('kind', value)}>{t(label)}</button>)}
        </div>
      </div>
    </header>
    {error ? <p className="field-error" role="alert">{error} <button className="text-button" onClick={onRetry}>{t('Повторить')}</button></p>
      : loading ? <p className="finance-caption" role="status">{t('Загружаем записи…')}</p>
      : !groups.size ? <div className="finance-operations-empty">
        <span className="finance-chip finance-tone-green"><Wallet size={19}/></span>
        <strong>{filtered ? t('Ничего не найдено') : t('Операций пока нет')}</strong>
        <p>{filtered ? t('Измените запрос или сбросьте фильтры.') : t('Добавьте доход или расход, чтобы увидеть его здесь.')}</p>
        {filtered ? <LifeLink action={() => onFilter(new URLSearchParams({month: filters.get('month')!, currency}))}>{t('Сбросить фильтры')}</LifeLink>
          : <LifeLink action={onAdd}>{t('Добавить первую операцию')}</LifeLink>}
      </div>
      : Array.from(groups, ([day, entries]) => {
        const total = dayTotals.find(item => item.day === day);
        return <section className="finance-day" key={day}>
          <h3>{day === today ? t('Сегодня') : day === shiftDay(today, -1) ? t('Вчера') : dayLabel(day)}
            {!filtered && total && <span>{money(total.balance, currency, true)}</span>}
          </h3>
          <ul>{entries.map(row => {
            const income = row.kind === 'income';
            const {label, icon: Icon, tone} = categoryDisplay(text(row.category));
            return <li key={row.id}><button className="finance-entry" type="button" onClick={() => onOpen(row)}>
              <span className={`finance-chip finance-tone-${tone}`}><Icon size={16} aria-hidden="true"/></span>
              <span className="finance-entry-label"><strong>{text(row.title)}</strong><small>{label}</small></span>
              <strong className={income ? 'finance-income' : undefined}>{income ? '+' : '−'}{money(text(row.amount), currency)}</strong>
            </button></li>;
          })}</ul>
        </section>;
      })}
  </LifeCard>;
}

export function FinanceDashboard({user, month, currency, revision, navigate, operations}: {
  user: User; month: string; currency: string; revision: unknown;
  navigate: (path: string) => void; operations: OperationsProps;
}) {
  const [snapshot, setSnapshot] = useState<{key: string; data?: Snapshot; error?: string} | null>(null);
  const [forecast, setForecast] = useState<{path: string; amount: string | null} | null>(null);
  const [retry, setRetry] = useState(0);
  const params = new URLSearchParams({month, currency});
  const key = `${user.id}:${params}`;
  const path = `/finance/overview?${params}&dashboard=true`;
  const pro = isPro(user);
  const today = todayKey(user.timezone);
  const coverage = pro && month === today.slice(0, 7)
    ? readFinanceCoverage(financeCoverageKey(user.id, month, currency, today), month, today) : null;
  const forecastPath = coverage ? `/finance/analysis?${params}&coverage_start=${encodeURIComponent(coverage)}` : null;
  useEffect(() => {
    const controller = new AbortController();
    api<Snapshot>(path, {signal: controller.signal}).then(data => {
      if (!controller.signal.aborted) setSnapshot({key, data});
    }).catch(error => {
      if (!controller.signal.aborted) setSnapshot({key, error: errorMessage(error)});
    });
    return () => controller.abort();
  }, [key, path, revision, retry]);
  useEffect(() => {
    if (!forecastPath) return;
    const controller = new AbortController();
    api<{forecast: {month_expense: string} | null}>(forecastPath, {signal: controller.signal}).then(response => {
      if (!controller.signal.aborted) setForecast({path: forecastPath, amount: response.forecast?.month_expense ?? null});
    }).catch(() => {
      if (!controller.signal.aborted) setForecast({path: forecastPath, amount: null});
    });
    return () => controller.abort();
  }, [forecastPath, user.id, revision, retry]);

  const current = snapshot?.key === key ? snapshot : null;
  const data = current?.data;
  const hasTransactions = !!data?.days.length;
  const hasExpenses = !!data?.categories.length;
  const subscriptions = data?.subscriptions;
  const forecastAmount = forecast?.path === forecastPath ? forecast?.amount : null;
  const spending = new Map(data?.categories.map(row => [row.category, {...row, budget: undefined as string | undefined}]));
  for (const budget of data?.budgets ?? []) spending.set(budget.category, {category: budget.category, amount: budget.spent, budget: budget.amount});
  const spendingRows = Array.from(spending.values()).sort((a, b) => Number(b.amount) - Number(a.amount));
  const budgetTotals = (data?.budgets ?? []).reduce((total, row) => ({
    limit: total.limit + Number(row.amount), spent: total.spent + Number(row.spent),
  }), {limit: 0, spent: 0});
  const to = (tab: string) => navigate(`/modules/finance/${tab}?${params}`);
  const monthlyCosts = subscriptions?.monthly_costs.map(Number) ?? [];
  const unavailable = t('Доступно с Pro');

  return <section className="finance-dashboard" aria-label={t('Сводка финансов')}>
    {current?.error && <p className="field-error" role="alert">{current.error} <button className="text-button" type="button" onClick={() => setRetry(value => value + 1)}>{t('Повторить')}</button></p>}
    <OverviewWidgets account={user.id} page="finance" groups={[
      {id: 'totals', title: t('Показатели'), widgets: {balance: t('Разница доходов и расходов'), expense: t('Расходы'), subscriptions: t('Подписки')}},
      {id: 'panels', title: t('Подробный обзор'), widgets: {categories: t('Куда ушли деньги'), upcoming: t('Ближайшие платежи'), forecast: t('Прогноз до конца месяца')}},
    ]}>
      <div className="life-finance-totals"><WidgetGroup name="totals">
        <LifeCard key="balance" className="life-finance-balance">
          <h2>{t('Разница доходов и расходов')}</h2>
          <strong className="finance-metric">{money(hasTransactions ? data?.balance : undefined, currency, true)}</strong>
          <dl className="finance-balance-facts">
            <div><dt>{t('Доходы')}</dt><dd>{money(hasTransactions ? data?.income : undefined, currency)}</dd></div>
            <div><dt>{t('Расходы')}</dt><dd>{money(hasTransactions ? data?.expense : undefined, currency)}</dd></div>
            <div><dt>{t('Бюджет на день')}</dt><dd>{money(data?.budget_per_day, currency)}</dd></div>
          </dl>
        </LifeCard>
        <LifeCard key="expense" className="finance-metric-card">
          <h2><button type="button" className="finance-card-link" onClick={() => navigate(`/modules/finance/transactions?${params}&kind=expense`)}>
            <span className="finance-chip finance-tone-gold"><Wallet size={15}/></span>{t('Расходы')}<ChevronRight size={15}/>
          </button></h2>
          <ExpenseTrend days={data?.days ?? []} month={month} today={today}/>
          <strong className="finance-metric">{money(hasExpenses ? data?.expense : undefined, currency)}</strong>
          <p className="finance-caption">{!hasExpenses ? t('Расходы за этот месяц пока не записаны.')
            : budgetTotals.limit ? t('{0}% установленных лимитов', Math.round(100 * budgetTotals.spent / budgetTotals.limit)) : t('За выбранный месяц')}</p>
        </LifeCard>
        <LifeCard key="subscriptions" className="finance-metric-card">
          <h2><button type="button" className="finance-card-link" onClick={() => to('subscriptions')}>
            <span className="finance-chip finance-tone-gold"><RefreshCw size={15}/></span>{t('Подписки')}<ChevronRight size={15}/>
          </button></h2>
          <div className="finance-subscription-bars">
            {monthlyCosts.length ? <LifeBars values={monthlyCosts} format={value => money(String(value), currency)}/>
              : <div className="finance-trend-placeholder" aria-hidden="true"/>}
          </div>
          <strong className="finance-metric">{money(subscriptions?.count ? subscriptions.monthly_total : undefined, currency)}
            {subscriptions?.count ? <small>{t(' в месяц')}</small> : null}
          </strong>
          <p className="finance-caption">{subscriptions?.next_due
            ? t('Активных: {0} · ближайший платёж {1}', subscriptions.count, dayLabel(subscriptions.next_due))
            : pro ? t('Подписки пока не добавлены.') : unavailable}</p>
        </LifeCard>
      </WidgetGroup></div>
      <div className="life-finance-panels"><WidgetGroup name="panels">
        <LifeCard key="categories" className="life-finance-categories">
          <header className="life-card-head"><div><h2>{t('Куда ушли деньги')}</h2>
            {hasExpenses && <p>{money(data?.expense, currency)}</p>}</div>
            {pro && <LifeLink action={() => to('budgets')}>{t('Бюджеты')}</LifeLink>}
          </header>
          <div className="life-spend-stack" aria-hidden="true">{(data?.categories ?? []).map(item => <i key={item.category}
            className={`finance-tone-${categoryDisplay(item.category).tone}`} style={{flexGrow: Number(item.amount)}}/>)}</div>
          {spendingRows.length ? <ul className="finance-spending">{spendingRows.map(item => {
            const {label, icon: Icon, tone} = categoryDisplay(item.category);
            const percent = item.budget ? 100 * Number(item.amount) / Number(item.budget) : 100 * Number(item.amount) / Number(data?.expense);
            const status = item.budget && percent >= 100 ? 'over' : item.budget && percent >= 80 ? 'near' : undefined;
            return <li key={item.category}><button type="button" className="finance-category" onClick={() => navigate(`/modules/finance/transactions?${params}&${new URLSearchParams({category: item.category, kind: 'expense'})}`)}>
              <span className={`finance-chip finance-tone-${tone}`}><Icon size={16} aria-hidden="true"/></span>
              <span>{label}</span><strong>{money(Number(item.amount) ? item.amount : undefined, currency)}{item.budget && <small> / {amount(item.budget)}</small>}</strong>
              <span className={`finance-track finance-tone-${tone}`} data-status={status} role="progressbar" aria-label={label} aria-valuenow={Math.min(100, Math.round(percent))}>
                <i style={{width: `${Math.min(percent, 100)}%`}}/>
              </span>
            </button></li>;
          })}</ul> : <>
            <p className="finance-caption">{t('Здесь появятся категории после первого расхода.')}</p>
            <ul className="finance-spending finance-spending-preview" aria-label={t('Расходы по категориям')}>
              {['food', 'home', 'transport', 'leisure'].map(key => {
                const {label, icon: Icon, tone} = categoryDisplay(key);
                return <li className="finance-category" key={key}>
                  <span className={`finance-chip finance-tone-${tone}`}><Icon size={16} aria-hidden="true"/></span>
                  <span>{label}</span><strong aria-hidden="true">—</strong><span className="finance-track" aria-hidden="true"/>
                </li>;
              })}
            </ul>
          </>}
        </LifeCard>
        <LifeCard key="upcoming" className="finance-upcoming">
          <header className="life-card-head"><div><h2>{t('Ближайшие платежи')}</h2>
            {!!subscriptions?.upcoming.length && <p>{t('На неделю · {0}', money(subscriptions.upcoming_total, currency))}</p>}</div>
            <LifeLink action={() => to('subscriptions')}>{t('Подписки')}</LifeLink>
          </header>
          {subscriptions?.upcoming.length ? <ul>{subscriptions.upcoming.map(payment => <li key={payment.id}>
            <button type="button" className="finance-entry" onClick={() => to('subscriptions/' + payment.id)}>
              <span className="finance-chip finance-tone-green" aria-hidden="true">{Array.from(payment.title)[0]}</span>
              <span className="finance-entry-label"><strong>{payment.title}</strong><small>{dayLabel(payment.day)}</small></span>
              <strong>{money(payment.amount, currency)}</strong>
            </button>
          </li>)}</ul> : <p className="finance-caption">{pro ? t('Ближайших платежей пока нет.') : unavailable}</p>}
        </LifeCard>
        <LifeCard key="forecast" className="finance-forecast">
          <header className="life-card-head"><h2>{t('Прогноз до конца месяца')}</h2><Sparkles size={16} aria-hidden="true"/></header>
          <p className="finance-metric">{forecastAmount ? `≈ ${money(forecastAmount, currency)}` : '—'}</p>
          <p className="finance-caption">{!pro ? unavailable : month !== today.slice(0, 7)
            ? t('Прогноз доступен для текущего месяца.') : forecastAmount ? t('Если средний темп расходов сохранится')
              : coverage ? t('Проверьте период учёта в аналитике.') : t('Откройте аналитику и укажите период полного учёта.')}</p>
          <LifeLink action={() => to('analysis')}>{t('Открыть аналитику')}</LifeLink>
        </LifeCard>
      </WidgetGroup></div>
    </OverviewWidgets>
    <FinanceOperations {...operations} dayTotals={data?.days ?? []} today={today} currency={currency}/>
  </section>;
}
