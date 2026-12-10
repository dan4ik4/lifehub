import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { t } from '../lib/language';
import type { Notify } from '../lib/types';
import type { Row } from './schema';

type Quote = { id: string; page: number | null; text: string };

export function BookQuotes({book, notify}: {book: Row; notify: Notify}) {
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<{page: string; text: string} | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);
  const path = `/books/${book.id}/quotes`;
  const maxPage = Number(book.total_pages ?? 100000);

  useEffect(() => {
    const controller = new AbortController();
    api<{items: Quote[]}>(path, {signal: controller.signal}).then(result => {
      if (!controller.signal.aborted) setQuotes(result.items);
    }).catch(error => {
      if (!controller.signal.aborted) setLoadError(errorMessage(error));
    });
    return () => controller.abort();
  }, [path, attempt]);

  function closeEditor() {
    setDraft(null);
    setSaveError('');
    addButton.current?.focus();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft?.text.trim() || saving || quotes === null) return;
    setSaving(true);
    setSaveError('');
    try {
      const quote = await api<Quote>(path, {method: 'POST', body: {page: Number(draft.page), text: draft.text.trim()}});
      setQuotes(items => [quote, ...(items ?? [])]);
      closeEditor();
      notify(t('Сохранено'));
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return <section className="book-quotes entry-form theme-books" aria-label={t('Цитаты')}>
    <header className="book-quotes-heading">
      <h3>{t('Цитаты')}</h3>
      <button ref={addButton} className="button secondary" type="button" aria-expanded={draft !== null}
        aria-disabled={saving}
        onClick={() => {
          if (saving) return;
          if (draft) return closeEditor();
          setDraft({page: Number(book.current_page) > 0 ? String(book.current_page) : '', text: ''});
        }}>
        <Plus size={16} aria-hidden="true"/>{t('Добавить цитату')}
      </button>
    </header>
    {draft && <form className="product-form book-quote-editor" onSubmit={save}>
      <label className="product-field">{t('Номер страницы')}
        <input type="number" required min={1} max={maxPage} step={1} value={draft.page} autoFocus={!draft.page}
          onChange={event => setDraft({...draft, page: event.target.value})}/>
      </label>
      <label className="product-field">{t('Текст цитаты')}
        <textarea required rows={3} maxLength={50000} value={draft.text} autoFocus={!!draft.page}
          onChange={event => setDraft({...draft, text: event.target.value})}/>
      </label>
      {saveError && <p className="field-error" role="alert">{saveError}</p>}
      <div className="book-quote-actions">
        <button className="button secondary" type="button" onClick={closeEditor} disabled={saving}>{t('Отмена')}</button>
        <button className="button primary" type="submit" disabled={saving || quotes === null || !draft.text.trim()}>
          {t('Сохранить цитату')}
        </button>
      </div>
    </form>}
    {loadError ? <p className="field-error" role="alert">{loadError} <button type="button" className="text-button"
      onClick={() => {setLoadError(''); setAttempt(value => value + 1);}}>{t('Повторить')}</button></p>
      : quotes === null ? <p role="status">{t('Загрузка…')}</p>
      : quotes.length ? <ul className="book-quote-list">{quotes.map(quote => <li key={quote.id}>
        <strong>{quote.page === null ? t('Страница не указана') : t('Стр. {0}', quote.page)}</strong>
        <blockquote>{quote.text}</blockquote>
      </li>)}</ul>
      : !draft && <p>{t('Цитат пока нет.')}</p>}
  </section>;
}
