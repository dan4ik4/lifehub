import base64

from sqlalchemy import select

from app.modules.finance.import_models import CsvImport
from app.modules.finance.models import Transaction
from app.workers.jobs.pdf_imports import run_pdf_section
from tests.test_csv_import import BASE, count, mapping, upload
from tests.test_pdf_import import TEXT, make_pdf, pdf_mapping, pdf_upload


def finish(app, settings, provider):
    for _ in range(128):
        if not run_pdf_section(app.state.session_factory, settings, provider=provider):
            return
    raise AssertionError('Statement did not finish in the allowed number of sections')


def test_auto_csv_uses_file_consent_without_chat_access(client, app, db, make_user, auth_headers, settings):
    user = make_user(plan='free', free_modules=['finance', 'health', 'books'])
    headers = auth_headers(user)
    app.state.csv_import_provider = mapping
    assert upload(client, headers, auto_apply=True, consent=False).status_code == 422
    queued = upload(client, headers, account='', auto_apply=True)
    assert queued.status_code == 200 and queued.json()['status'] == 'processing'
    assert count(db) == 0
    assert upload(client, headers, account='', auto_apply=True).json()['id'] == queued.json()['id']

    finish(app, settings, mapping)
    path = BASE + '/' + queued.json()['id']
    saved = client.get(path, headers=headers).json()
    assert saved['status'] == 'applied' and saved['rows'] == []
    assert saved['result']['added'] == 2 and saved['result']['skipped_transfers'] == 1
    assert saved['result']['totals_minor'] == {'PLN': {'income': '500', 'expense': '1230'}}
    assert saved['result']['latest'] == {'day': '2026-01-06', 'currency': 'PLN'}
    transactions = db.scalars(select(Transaction).where(Transaction.user_id == user.id)).all()
    assert {(item.title, item.category, item.kind) for item in transactions} == {
        ('Sklep', 'food', 'expense'), ('Zwrot', 'food', 'income'),
    }

    again = upload(client, headers, key='again', account='', auto_apply=True).json()
    finish(app, settings, mapping)
    assert client.get(BASE + '/' + again['id'], headers=headers).json()['result']['skipped_duplicates'] == 2
    assert count(db) == 2
    other = auth_headers(make_user())
    assert client.get(path, headers=other).status_code == 404


def test_auto_tab_delimited_monthly_export_keeps_identical_purchases(client, app, db, make_user, auth_headers, settings):
    headers = auth_headers(make_user())
    table = 'Data\tTytuł\tKwota (EUR)\tWaluta\tID\n'
    table += '2026-01-05\tZakupy w Łodzi\t-12,30\t\t\n' * 132
    app.state.csv_import_provider = mapping
    encoded = base64.b64encode(table.encode('cp1250')).decode()
    queued = upload(client, headers, data=encoded, auto_apply=True, currency='PLN').json()
    assert queued['status'] == 'processing'
    assert run_pdf_section(app.state.session_factory, settings, provider=mapping)
    assert count(db) == 0
    finish(app, settings, mapping)
    result = client.get(BASE + '/' + queued['id'], headers=headers).json()['result']
    assert result['added'] == 132
    assert result['latest']['currency'] == 'EUR' and result['totals_minor']['EUR']['expense'] == str(132 * 1230)
    assert {row.title for row in db.scalars(select(Transaction))} == {'Zakupy w Łodzi'}


def test_auto_pdf_imports_monthly_operations_without_raw_lines(client, app, db, make_user, auth_headers, settings):
    user = make_user()
    headers = auth_headers(user)
    app.state.pdf_import_provider = pdf_mapping
    pages = [[TEXT[0], *(f'05.01.2026 Sklep -12,30 PLN a{i}' for i in range(day * 8, day * 8 + 8)),
              'Closing balance 92,70 PLN'] for day in range(15)]
    raw = make_pdf(pages)
    queued = pdf_upload(client, headers, raw=raw, auto_apply=True, account='').json()
    assert queued['status'] == 'processing'
    assert run_pdf_section(app.state.session_factory, settings, provider=pdf_mapping)
    assert count(db) == 0
    finish(app, settings, pdf_mapping)
    result = client.get(BASE + '/' + queued['id'], headers=headers).json()
    assert result['status'] == 'applied' and result['rows'] == []
    assert result['result']['added'] == 120
    assert result['result']['totals_minor']['PLN']['expense'] == '147600'
    item = db.scalar(select(CsvImport).where(CsvImport.user_id == user.id))
    assert item.pdf_payload is None and item.rows == []


def test_auto_pdf_does_not_save_unverified_amounts_or_balances(client, app, db, make_user, auth_headers, settings):
    headers = auth_headers(make_user())
    app.state.pdf_import_provider = pdf_mapping
    raw = make_pdf([[TEXT[0], '05.01.2026 Sklep -12,30 PLN a1', TEXT[2], '07.01.2026 Closing balance +92,70 PLN']])
    queued = pdf_upload(client, headers, raw=raw, auto_apply=True).json()

    def unverified(lines):
        data = pdf_mapping(lines)
        data['blocks'][1].update(amount='12,30', kind='income')
        return data

    finish(app, settings, unverified)
    result = client.get(BASE + '/' + queued['id'], headers=headers).json()['result']
    assert result['added'] == 1 and result['skipped_unrecognized'] == 1
    assert db.scalar(select(Transaction)).title == 'Zwrot'
