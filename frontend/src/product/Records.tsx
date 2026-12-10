import { t } from '../lib/language';
import { BookCover, DiaryComposer, ReadingPanel } from './ReadingJournal';
import { BudgetOverview } from './BudgetOverview';
import { openWorkout, useActiveWorkout } from './WorkoutSession';
import { WorkoutActivity } from './HealthOverview';
import { CsvImportDialog } from '../components/CsvImport';
import { displayWeight, weightLabel } from './weight';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronLeft, ChevronRight, LoaderCircle, Pencil, Plus, RefreshCw, Search, Trash2, Upload } from 'lucide-react';
import { api, errorMessage, invalidateSharedReads } from '../lib/api';
import { dayLabel, shiftMonth, todayKey } from '../lib/dates';
import type { User, Notify } from '../lib/types';
import { ConfirmDialog, EmptyState } from '../components/ui';
import { bodyFor } from './schema';
import type { Row, Section } from './schema';
import { FinanceOverview, RecordDetail } from './details';
import { FinanceCurrency, FinanceDashboard } from './FinanceDashboard';
import { HealthChart, BookStats, SmartGuide, WeightTarget, NutritionBalance, DiaryCalendar } from './Extras';
import { isPro, text, dateLabel, amount, Progress } from './recordPresentation';
import { RecordEditor } from './RecordEditor';
import { BookCatalog as Catalog } from './BookCatalog';

function useRows(path: string) {
  const [rows, setRows] = useState<Row[]>([]),
    [loadedPath, setLoadedPath] = useState(''),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [more, setMore] = useState(false),
    [busy, setBusy] = useState(false);
  const sequence = useRef(0),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      sequence.current++;
    };
  }, []);
  const load = useCallback(
    async (offset = 0) => {
      const seq = ++sequence.current;
      setBusy(true);
      setError("");
      try {
        const result = await api<{ items: Row[]; has_more: boolean }>(
          path + (path.includes("?") ? "&" : "?") + `limit=50&offset=${offset}`,
        );
        if (mounted.current && seq === sequence.current) {
          setRows((old) => (offset ? [...old, ...result.items] : result.items));
          setLoadedPath(path);
          setMore(result.has_more);
        }
      } catch (e) {
        if (mounted.current && seq === sequence.current)
          setError(errorMessage(e));
      } finally {
        if (mounted.current && seq === sequence.current) {
          setBusy(false);
          setLoading(false);
        }
      }
    },
    [path],
  );
  useEffect(() => {
    void load();
    const focus = () => void load();
    window.addEventListener("focus", focus);
    window.addEventListener("lifehub:data-changed", focus);
    return () => {
      window.removeEventListener("focus", focus);
      window.removeEventListener("lifehub:data-changed", focus);
    };
  }, [load]);
  return { rows, loadedPath, loading, error, more, busy, load };
}
export function Records({
  section: s,
  user,
  notify,
  route,
  search,
  navigate,
  recordId, financeHome=false,
}: {
  section: Section;
  user: User;
  notify: Notify;
  route: string;
  search: string;
  navigate: (path:string)=>void;
  recordId?: string; financeHome?:boolean;
}) {
  const [editor, setEditor] = useState<Record<string, unknown> | null>(null),
    [deleting, setDeleting] = useState<Row | null>(null),
    [detail, setDetail] = useState<Row | null>(null),
    [query, setQuery] = useState(""),
    [searched, setSearched] = useState(""),
    [catalog, setCatalog] = useState(false),
    [busyId, setBusyId] = useState(""),
    [smart, setSmart] = useState(false),
    [filterDay, setFilterDay] = useState(()=> {
      const initial = new URLSearchParams(search).get('day')??'';
      return s.key==='diary' && /^\d{4}-\d{2}-\d{2}$/.test(initial) ? initial : '';
    }),
    [bookStatus, setBookStatus] = useState(s.key==="books"?"want":"");
  const activeWorkout=useActiveWorkout(user.id);
  const params = new URLSearchParams(search);
  const currency = /^[A-Z]{3}$/.test(params.get('currency')??'') ? params.get('currency')! : 'PLN';
  const month = /^[1-8]\d{3}-(0[1-9]|1[0-2])$/.test(params.get('month')??'') ? params.get('month')! : todayKey(user.timezone).slice(0,7);
  const financeFilter = new URLSearchParams({month,currency});
  if (params.get('category')) financeFilter.set('category',params.get('category')!);
  if (params.get('kind')) financeFilter.set('kind',params.get('kind')!);
  if (s.key==='transactions'&&params.get('q')) financeFilter.set('q',params.get('q')!);
  const [importOpen,setImportOpen] = useState(false);
  const [linkError,setLinkError] = useState('');
  const pro = isPro(user);
  const saveFilter = (next:URLSearchParams) => navigate(route+(next.size?'?'+next:''));
  const saveFinanceFilter = (next: URLSearchParams) => navigate('/modules/finance?' + next);
  const showDetail = (row:Pick<Row, 'id'>) => navigate((financeHome ? '/modules/finance/overview' : route)+'/'+row.id+(search?'?'+search:''));
  const closeDetail = () => {
    setDetail(null);
    navigate((financeHome ? '/modules/finance' : route)+(search?'?'+search:''));
  };
  useEffect(() => {
    if (!financeHome) return;
    const shortcut = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'f' || event.repeat || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
          document.querySelector('dialog[open]') || (event.target instanceof HTMLElement &&
            (event.target.isContentEditable || event.target.matches('input,textarea,select')))) return;
      event.preventDefault();
      setEditor({currency});
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [currency, financeHome]);
  useEffect(() => {
    setLinkError('');
    setDetail(null);
    if (!recordId) return;
    const controller = new AbortController();
    api<Row>(s.path+'/'+encodeURIComponent(recordId),{signal:controller.signal}).then(row => {
      if (!controller.signal.aborted) setDetail(row);
    }).catch(cause => {
      if (!controller.signal.aborted) setLinkError(errorMessage(cause));
    });
    return () => controller.abort();
  }, [recordId,s.path]);
  const base =
    s.key === "diary" && searched
      ? s.path + "/search?q=" + encodeURIComponent(searched)
      : s.key === "transactions" ? "/finance/transaction-history?"+financeFilter : s.path;
  const filter = filterDay
    ? "day=" + filterDay
    : bookStatus
      ? "status=" + bookStatus
      : "";
  const data = useRows(
      base + (filter ? (base.includes("?") ? "&" : "?") + filter : ""),
    ),
    day = todayKey(user.timezone);
  async function toggle(h: Row) {
    if (busyId) return;
    setBusyId(h.id);
    try {
      await api(`/habits/${h.id}/checkins`, {
        method: "POST",
        body: {
          version: h.version,
          day,
          value: h.today_complete ? 0 : h.target,
        },
      });
      await data.load();
    } catch (e) {
      notify(errorMessage(e), "error");
      await data.load();
    } finally {
      setBusyId("");
    }
  }
  return (
    <section className={'product-section life-section-'+s.key+(financeHome ? ' finance-home' : '')}>
      <div className={'section-toolbar life-record-heading'+(financeHome ? ' finance-home-heading' : '')}>
        <div><span className="life-page-eyebrow">{route.includes('/health/')?t("Здоровье"):route.includes('/finance/')?t("Финансы"):t("Книги и дневник")}</span>
          {financeHome?<div className="life-finance-month">
            <button className="icon-button" aria-label={t("Предыдущий месяц")} onClick={()=>saveFinanceFilter(new URLSearchParams({month:shiftMonth(month+'-01',-1).slice(0,7),currency}))}><ChevronLeft size={17}/></button>
            <h1>{dayLabel(month+'-01',{month:'long',year:'numeric'}).replace(' г.','')}</h1>
            <button className="icon-button" aria-label={t("Следующий месяц")} onClick={()=>saveFinanceFilter(new URLSearchParams({month:shiftMonth(month+'-01',1).slice(0,7),currency}))}><ChevronRight size={17}/></button>
          </div>:<h1>{s.label}</h1>}
        </div>
        <div className="product-actions">
          {financeHome && <FinanceCurrency value={currency} onChange={value => saveFinanceFilter(new URLSearchParams({month, currency: value}))}/>}
          <button
            className="icon-button"
            disabled={data.busy}
            aria-label={t("Обновить")}
            onClick={() => { invalidateSharedReads(); void data.load(); }}
          >
            <RefreshCw size={18} className={data.busy ? "spinner" : ""} />
          </button>
          {s.key === "books" && (
            <button
              className="button secondary"
              onClick={() => setCatalog(true)}
            >
              <Search size={16} />
              {t("Найти книгу")}
            </button>
          )}
          {s.key === "goals" && (
            <button className="button secondary" onClick={() => setSmart(true)}>
              {t("Помочь сформулировать")}
            </button>
          )}
          {s.key==='transactions' && <button className="button secondary" onClick={() => setImportOpen(true)}>{financeHome&&<Upload size={15}/>} {t("Импорт выписки")}</button>}
          <button className="button primary" aria-keyshortcuts={financeHome ? 'F' : undefined} onClick={() => setEditor(s.key==='transactions'?{currency}:s.key==='budgets'?{month,currency}:s.key==='diary'&&filterDay?{day:filterDay}:{})}>
            <Plus size={17}/>{financeHome ? <>{t('Операция')}<kbd aria-hidden="true">F</kbd></> :
              (({workouts:t("Записать вручную"),sleep:t("Записать сон"),weight:t("Записать вес"),diary:t("Написать"),transactions:t("Добавить операцию"),books:t("Добавить книгу"),nutrition:t("Добавить приём пищи")} as Record<string,string>)[s.key]??t("Добавить"))}
          </button>
          {s.key==='workouts'&&<button className="button primary life-brown-button" onClick={()=>openWorkout()}>{activeWorkout?t("Продолжить тренировку"):t("Начать тренировку")}</button>}
        </div>
      </div>
      {["sleep", "weight"].includes(s.key) && (
        <HealthChart section={s.key} user={user} revision={data.rows} />
      )}
      {s.key==='workouts' && <WorkoutActivity user={user} revision={data.rows} onSelect={showDetail}/>}
      {s.key==='budgets'&&<BudgetOverview month={month} currency={currency} revision={data.rows} notify={notify} navigate={navigate} onRefresh={()=>void data.load()}/>}
      {s.key === "weight" && pro && (
        <WeightTarget
          unit={user.weight_unit}
          onChanged={() => void data.load()}
        />
      )}
      {s.key === "nutrition" && (
        <NutritionBalance user={user} revision={data.rows} />
      )}
      {s.key==="books"&&<ReadingPanel user={user} rows={data.rows} pro={pro} notify={notify} onOpen={showDetail} onSaved={()=>void data.load()}/>}
      {s.key === "books" && pro && <details className="hub-disclosure"><summary>{t("Статистика чтения")}</summary><BookStats revision={data.rows}/></details>}
      {s.key==="books"&&<div className="life-shelf-head"><h2>{bookStatus==='reading'?t("Читаю"):bookStatus==='read'?t("Прочитано"):t("Хочу прочитать")}</h2>
        <div className="segmented" aria-label={t("Полки")}>{[['want',t("Хочу")],['reading',t("Читаю")],['read',t("Прочитано")]].map(([key,label])=><button key={key} type="button" aria-pressed={bookStatus===key} className={bookStatus===key?'selected':''} onClick={()=>setBookStatus(key)}>{label}</button>)}</div></div>}
      {s.key==="diary"&&<DiaryComposer user={user} day={filterDay||day} notify={notify} onSaved={()=>void data.load()}/>}
      {s.key==="diary"&&<aside className="life-diary-aside">
        <DiaryCalendar selected={filterDay} onSelect={setFilterDay} user={user} revision={data.rows}/>
        <button className="life-text-link" type="button" onClick={()=>navigate('/modules/insights')}>{t("Недельный обзор в итогах")}<ArrowRight size={14}/></button>
        {filterDay&&<button className="button secondary" onClick={()=>setFilterDay('')}>{t("Показать все дни")}</button>}
      </aside>}
      {s.key==='transactions' && (financeHome ? <FinanceDashboard user={user} month={month} currency={currency} revision={data.rows} navigate={navigate}
        operations={{filters: financeFilter, rows: data.loadedPath === base ? data.rows : [], loading: data.loading || data.loadedPath !== base,
          error: data.error, onFilter: saveFinanceFilter, onOpen: showDetail, onAdd: () => setEditor({currency}), onRetry: () => void data.load()}}/>
        : <>
        <FinanceOverview user={user} revision={data.rows} preferences={financeFilter} onSelect={saveFilter}
          onCategory={saveFilter}/>
        <div className="hub-filter-row" aria-label={t("Фильтры операций")}>
          <form onSubmit={event=>{event.preventDefault();const next=new URLSearchParams(financeFilter);if(query.trim())next.set('q',query.trim());else next.delete('q');saveFilter(next);}}>
            <input aria-label={t("Поиск операций")} value={query} onChange={event=>setQuery(event.target.value)} maxLength={120} placeholder={t("Название или категория")}/>
            <button className="button secondary" type="submit"><Search size={15}/>{t("Найти")}</button>
          </form>
          <label>{t("Тип")}<select value={params.get('kind')??''} onChange={event => {
            const next = new URLSearchParams(financeFilter);
            if (event.target.value) next.set('kind',event.target.value); else next.delete('kind');
            saveFilter(next);
          }}><option value="">{t("Все операции")}</option><option value="expense">{t("Расходы")}</option><option value="income">{t("Доходы")}</option></select></label>
          {params.get('category') && <button className="button secondary" onClick={() => {
            const next = new URLSearchParams(financeFilter);
            next.delete('category');
            saveFilter(next);
          }}>{t("Снять фильтр «")}{params.get('category')}»</button>}
        </div>
      </>)}
      {importOpen && <CsvImportDialog onClose={() => setImportOpen(false)} defaultCurrency={currency} onTransactions={navigate}/>}
      {linkError && <p className="field-error" role="alert">{linkError}</p>}
      {s.key === "diary" && pro && (
        <form
          className="product-search"
          onSubmit={(e) => {
            e.preventDefault();
            setSearched(query.trim());
          }}
        >
          <Search size={18} />
          <input
            aria-label={t("Поиск в дневнике")}
            placeholder={t("Найти мысль или событие…")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={200}
          />
          <button className="button secondary" type="submit">
            {t("Найти")}
          </button>
          {searched && (
            <button
              type="button"
              className="button ghost"
              onClick={() => {
                setQuery("");
                setSearched("");
              }}
            >
              {t("Сбросить")}
            </button>
          )}
        </form>
      )}
      {!financeHome && data.error && (
        <div role="alert" className="product-error">
          {data.error}
          <button className="text-button" onClick={() => void data.load()}>
            {t("Повторить")}
          </button>
        </div>
      )}
      {!financeHome && (data.loading ? (
        <div className="product-loading" role="status">
          <LoaderCircle size={24} className="spinner" />
          {t("Загружаем записи…")}
        </div>
      ) : data.rows.length === 0 ? (
        <EmptyState
          title={
            searched ? t("Ничего не найдено") : t("Здесь начинается ваша история")
          }
          text={searched ? t("Попробуйте другое слово.") : s.description}
          action={searched ? undefined : t("Добавить первую запись")}
          onAction={() => setEditor({})}
        />
      ) : (
        <div className={`record-grid record-layout-${s.key}`}>
          {data.rows.map((row) => (
            <article className={`record-card record-${s.key}`} key={row.id}>
              <div className="record-head">
                <span className="record-eyebrow">{subtitle(s, row)}</span>
                <div>
                  <button
                    className="icon-button"
                    aria-label={t("Изменить {0}", text(row.title) || s.singular)}
                    onClick={() => setEditor(row)}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={t("Удалить {0}", text(row.title) || s.singular)}
                    onClick={() => setDeleting(row)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
              {s.key==='books'&&<button className="life-shelf-cover" onClick={()=>showDetail(row)} aria-label={t("Открыть ")+row.title}><BookCover book={row}/></button>}
              <RecordContent section={s} row={row} user={user} />
              {s.key==='programs'&&<button className="button secondary" onClick={()=>openWorkout(row)}>{t("Начать")}</button>}
              {s.key==='diary'&&Array.isArray(row.tags)&&row.tags.length>0&&<div className="life-diary-tags">{row.tags.map((tag,index)=><button key={index} disabled={!pro} onClick={()=>{setQuery(String(tag));setSearched(String(tag));}}>{String(tag)}</button>)}</div>}
              {s.key === "habits" && (
                <button
                  className="text-button"
                  disabled={!!busyId}
                  onClick={async () => {
                    setBusyId(row.id);
                    try {
                      await api("/habits/" + row.id, {
                        method: "PATCH",
                        body: {
                          ...bodyFor(s, row),
                          archived: !row.archived,
                          version: row.version,
                        },
                      });
                      await data.load();
                    } catch (e) {
                      notify(errorMessage(e), "error");
                    } finally {
                      setBusyId("");
                    }
                  }}
                >
                  {row.archived ? t("Вернуть из архива") : t("В архив")}
                </button>
              )}
              <div className="record-bottom">
                {s.key === "habits" ? (
                  <>
                    <button
                      className={`button ${row.today_complete ? "secondary" : "primary"}`}
                      disabled={
                        !!busyId ||
                        Boolean(row.archived) ||
                        !((row.weekdays as number[]) || []).includes(
                          (new Date(day + "T12:00:00").getDay() + 6) % 7,
                        )
                      }
                      onClick={() => void toggle(row)}
                    >
                      {row.today_complete ? (
                        <Check size={16} />
                      ) : (
                        <Plus size={16} />
                      )}{" "}
                      {row.today_complete ? t("Выполнено") : t("Отметить сегодня")}
                    </button>
                    <button
                      className="text-button"
                      onClick={() => showDetail(row)}
                    >
                      {t("История")}
                      <ChevronRight size={14} />
                    </button>
                  </>
                ) : ["goals", "medications", "debts", "savings"].includes(
                    s.key,
                  ) ? (
                  <button
                    className="text-button"
                    onClick={() => showDetail(row)}
                  >
                    {s.key === "goals"
                      ? t("Открыть цель")
                      : s.key === "debts"
                        ? t("Погашения")
                        : s.key === "savings"
                          ? t("История баланса")
                          : t("Отметки приёма")}
                    <ArrowRight size={15} />
                  </button>
                ) : s.key === "diary" ? (
                  <button
                    className="text-button"
                    onClick={() => showDetail(row)}
                  >
                    {t("Читать запись")}
                    <ArrowRight size={15} />
                  </button>
                ) : <button className="text-button" onClick={() => showDetail(row)}>{t("Открыть")}<ArrowRight size={15}/></button>}
              </div>
            </article>
          ))}
        </div>
      ))}
      {data.more && (!financeHome || data.loadedPath === base) && (
        <button
          className="button secondary load-more"
          disabled={data.busy}
          onClick={() => void data.load(data.rows.length)}
        >
          {t("Показать ещё")}
        </button>
      )}
      {smart && (
        <SmartGuide
          onClose={() => setSmart(false)}
          onComplete={(values) => {
            setSmart(false);
            setEditor(values);
          }}
        />
      )}
      {editor && (
        <RecordEditor
          section={s}
          initial={editor}
          user={user}
          onClose={() => setEditor(null)}
          onOpenExistingBook={id => { setEditor(null); showDetail({id}); }}
          onSave={async (body) => {
            await api(s.path + (editor.id ? "/" + editor.id : ""), {
              method: editor.id ? "PATCH" : "POST",
              body: {
                ...body,
                ...(editor.id ? { version: editor.version } : {}),
              },
            });
            await data.load();
            notify(t("Запись сохранена"));
            setEditor(null);
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={t("Удалить запись?")}
          description={t("Запись исчезнет из этого раздела. Остальные записи останутся на месте.")}
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await api(
              s.path + "/" + deleting.id + "?version=" + deleting.version,
              { method: "DELETE" },
            );
            await data.load();
            notify(t("Запись удалена"));
          }}
        />
      )}
      {catalog && (
        <Catalog
          onClose={() => setCatalog(false)}
          onSelect={(row) => {
            setCatalog(false);
            setEditor(row);
          }}
        />
      )}
      {detail && (
        <RecordDetail
          section={s}
          initial={detail}
          user={user}
          onClose={() => { closeDetail(); void data.load(); }}
          onEdit={() => { closeDetail(); setEditor(detail); }}
          onDelete={financeHome ? () => { closeDetail(); setDeleting(detail); } : undefined}
          notify={notify}
        />
      )}
    </section>
  );
}
function subtitle(s: Section, r: Row) {
  if (r.day) return dateLabel(r.day);
  if (r.month) return text(r.month);
  if (r.next_payment)
    return t("Платёж ") + dateLabel(r.next_due || r.next_payment);
  if (r.status)
    return (
      s.fields
        .find((f) => f.key === "status")
        ?.options?.find((o) => o[0] === r.status)?.[1] || text(r.status)
    );
  if (s.key === "sleep") return dateLabel(r.end_at);
  if (s.key === "habits")
    return r.archived
      ? t("В архиве")
      : (r.weekdays as number[])
          .map((x) => [t("Пн"), t("Вт"), t("Ср"), t("Чт"), t("Пт"), t("Сб"), t("Вс")][x])
          .join(" · ");
  return s.singular;
}

function RecordContent({
  section: s,
  row: r,
  user,
}: {
  section: Section;
  row: Row;
  user: User;
}) {
  return (
    <>
      <h3>
        {text(r.title) ||
          (s.key === "weight"
            ? amount(displayWeight(r.kg, user.weight_unit)) +
              " " +
              weightLabel(user.weight_unit)
            : s.key === "sleep"
              ? amount(
                  (Date.parse(text(r.end_at)) - Date.parse(text(r.start_at))) /
                    3600000,
                ) + t(" ч сна")
              : s.key === "diary"
                ? t("Мысли дня")
                : text(r.category))}
      </h3>
      {!!r.author && <p className="muted">{text(r.author)}</p>}
      {!!r.description && (
        <p className="record-description">{text(r.description)}</p>
      )}
      {s.key === "goals" && (
        <>
          <Progress value={Number(r.progress)} label={t("Прогресс цели")} />
          {!!r.due_date && <small>{t("До")} {dateLabel(r.due_date)}</small>}
        </>
      )}
      {s.key === "habits" && (
        <p className="record-metric">
          {amount(r.today_value)} / {amount(r.target)}{" "}
          <small>{text(r.unit) || t("за сегодня")}</small>
        </p>
      )}
      {s.key === "programs" && (
        <div>
          {(
            r.exercises as {
              name: string;
              sets: number;
              reps: number;
              kg: number | null;
            }[]
          ).map((e, i) => (
            <p key={i}>
              {e.name} · {e.sets} × {e.reps}
              {e.kg !== null ? " · " + e.kg + t(" кг") : ""}
            </p>
          ))}
        </div>
      )}
      {s.key === "workouts" && (
        <p className="record-metric">
          {amount(r.minutes)} <small>{t("мин")}</small>
        </p>
      )}
      {s.key === "sleep" && (
        <p className="muted">{t("Качество")} {text(r.quality)} {t("из 5")}</p>
      )}
      {s.key === "nutrition" && (
        <>
          <p className="record-metric">
            {amount(r.calories)} <small>{t("ккал")}</small>
          </p>
          <p className="muted">{t("Б")} {amount(r.protein)} {t("· Ж")} {amount(r.fat)} {t("· У")} {amount(r.carbs)}
          </p>
        </>
      )}
      {s.key === "medications" && (
        <>
          <p>{text(r.dosage)}</p>
          <p className="muted">{(r.times as string[]).join(" · ")}</p>
        </>
      )}
      {r.amount !== undefined && (
        <p className={`record-metric ${r.kind === "income" ? "income" : ""}`}>
          {r.kind === "expense" ? "−" : r.kind === "income" ? "+" : ""}
          {amount(r.amount)} <small>{text(r.currency)}</small>
        </p>
      )}
      {s.key === "saving-goals" && (
        <>
          <Progress
            value={(Number(r.saved) / Number(r.target)) * 100}
            label={t("Накоплено")}
          />
          <p>
            {amount(r.saved)} / {amount(r.target)} {text(r.currency)}
          </p>
          <small>{t("До")} {dateLabel(r.due_date)}</small>
          {r.monthly_needed !== undefined && (
            <p className="muted">
              {t("Откладывать примерно")} {amount(r.monthly_needed)} {text(r.currency)}{" "}
              {t("/ мес.")}
            </p>
          )}
        </>
      )}
      {s.key === "books" && (
        <>
          <Progress
            value={
              r.total_pages
                ? (Number(r.current_page) / Number(r.total_pages)) * 100
                : 0
            }
            label={t("{0} / {1} страниц", text(r.current_page), r.total_pages || "?")}
          />
          {!!r.rating && (
            <p aria-label={t("Оценка {0} из 5", r.rating)}>
              {"★".repeat(Number(r.rating))}
              {"☆".repeat(5 - Number(r.rating))}
            </p>
          )}
        </>
      )}
      {s.key === "diary" && (
        <p className="diary-preview">
          {text(r.text).slice(0, 100)}
          {text(r.text).length > 100 ? "…" : ""}
        </p>
      )}
    </>
  );
}
