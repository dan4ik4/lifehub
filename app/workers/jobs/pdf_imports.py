"""Resume encrypted bank statements without holding database locks during AI calls."""
import json
import logging
from collections import Counter
from datetime import timedelta

from sqlalchemy import or_, select

from app.core.database import utcnow
from app.core.errors import AppError
from app.core.security import decrypt_secret, encrypt_secret
from app.modules.finance.csv_import import (
    CsvMapping, csv_window, finish_statement, generate_mapping, locked_import_owner, normalize_rows,
)
from app.modules.finance.import_models import CsvImport
from app.modules.finance.pdf_extract import MAX_OPERATIONS
from app.modules.finance.pdf_import import PdfBlock, document_header, generate_pdf_mapping, map_section, normalize_pdf

log = logging.getLogger(__name__)
MAX_SECTIONS = 128


def map_csv(payload, provider):
    table = payload['table']
    offset = payload.get('offset', 0)
    window = csv_window(table, offset, payload.get('header'))
    mapping = CsvMapping.model_validate(provider(window))
    start = mapping.header_row + 1
    annotations = [row.row for row in mapping.rows]
    if start >= len(window) or sorted(annotations) != list(range(start, len(window))):
        raise AppError(502, 'model_error', 'ИИ обработал не все строки таблицы.')
    layout = mapping.model_dump(exclude={'header_row', 'rows'})
    if offset and (mapping.header_row != 0 or layout != payload['layout']):
        raise AppError(502, 'model_error', 'Колонки выписки распознаны по-разному в её частях.')
    if not offset:
        payload['layout'] = layout
        payload['header'] = window[mapping.header_row]
    payload.setdefault('csv_mappings', []).append(mapping.model_dump(mode='json'))
    payload['offset'] = offset + len(window) - int(bool(offset))
    return payload['offset'] == len(table)


def normalize_csv(payload, user):
    rows = []
    table, header = payload['table'], payload['header']
    occurrences = Counter()
    offset = 0
    for data in payload['csv_mappings']:
        window = csv_window(table, offset, header if offset else None)
        rows.extend(normalize_rows(window, CsvMapping.model_validate(data), payload['currency'], user,
                                   occurrences=occurrences, automatic=True))
        offset += len(window) - int(bool(offset))
    if len(rows) > MAX_OPERATIONS:
        raise AppError(422, 'invalid_csv', 'В таблице больше 1500 операций.')
    return rows


def run_pdf_section(session_factory, settings, provider=None):
    now = utcnow()
    lease = now + timedelta(minutes=3)
    with session_factory() as db:
        item = db.scalar(select(CsvImport).where(CsvImport.status == 'processing',
            CsvImport.pdf_payload.is_not(None), CsvImport.created_at >= now - timedelta(hours=24),
            or_(CsvImport.pdf_claim_until.is_(None), CsvImport.pdf_claim_until <= now))
            .order_by(CsvImport.created_at).limit(1).with_for_update(skip_locked=True))
        if item is None:
            return False
        item_id, user_id, encrypted, source = item.id, item.user_id, item.pdf_payload, item.source_format
        item.pdf_claim_until = lease
        db.commit()

    try:
        payload = json.loads(decrypt_secret(encrypted, settings.encryption_key))
        automatic = payload.get('automatic', False)
        with session_factory() as db:
            locked_import_owner(db, user_id, automatic=automatic)
        sections = payload.get('sections', 0)
        if sections >= MAX_SECTIONS:
            raise AppError(422, 'statement_content_too_large', 'Выписка превышает предел обработки.')
        if source == 'csv':
            complete = map_csv(payload, provider or (lambda table: generate_mapping(settings, table)))
        else:
            lines, blocks = payload['lines'], payload['blocks']
            offset = blocks[-1]['last_line'] + 1 if blocks else 0
            header = document_header(lines) if offset else ()
            mapped = map_section(lines, offset, provider or (lambda window: generate_pdf_mapping(settings, window, header=header)))
            blocks.extend(block.model_dump(mode='json') for block in mapped)
            complete = mapped[-1].last_line == len(lines) - 1
        with session_factory() as db:
            user = locked_import_owner(db, user_id, automatic=automatic)
            item = db.get(CsvImport, item_id, with_for_update=True)
            if not item or item.pdf_claim_until != lease or item.status != 'processing':
                return True
            if complete:
                rows = (normalize_csv(payload, user) if source == 'csv' else
                        normalize_pdf(lines, [PdfBlock.model_validate(block) for block in blocks], payload['currency'], user,
                                      automatic=automatic))
                finish_statement(db, user, item, rows, automatic=automatic)
            else:
                payload['sections'] = sections + 1
                item.pdf_payload = encrypt_secret(json.dumps(payload), settings.encryption_key)
                item.pdf_claim_until = None
            db.commit()
    except Exception as exc:
        with session_factory() as db:
            item = db.get(CsvImport, item_id, with_for_update=True)
            if item and item.pdf_claim_until == lease and item.status == 'processing':
                item.status = 'failed'
                item.result = {'error_code': exc.code if isinstance(exc, AppError) else 'model_error'}
                item.pdf_payload = None
                item.pdf_claim_until = None
                db.commit()
        if not isinstance(exc, AppError):
            log.warning('Bank statement section could not be processed')
    return True


def pdf_loop(session_factory, settings, stopped):
    while not stopped.is_set():
        try:
            if run_pdf_section(session_factory, settings):
                continue
        except Exception:
            log.warning('Bank statement worker tick failed; deferred imports will be retried')
        stopped.wait(settings.worker_poll_seconds)
