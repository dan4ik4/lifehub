import {t} from '../lib/language';
import {useCallback, useEffect, useRef, useState} from 'react';
import {CheckCircle2, FileSpreadsheet, LoaderCircle} from 'lucide-react';
import {api, ApiError, errorMessage} from '../lib/api';
import {Modal} from './ui';
import {formatCents} from '../lib/csvImport';
import './csv-import.css';

type Destination = {day:string;currency:string};
type Statement = {
  id:string; account:string; source_format:'csv'|'pdf'; status:'processing'|'pending'|'applied'|'failed';
  result:null|{
    added?:number; skipped_duplicates?:number; skipped_unrecognized?:number; skipped_transfers?:number;
    error_code?:string; totals_minor?:Record<string,{income:string;expense:string}>; latest?:Destination;
  };
};
const defaults = 'Банковская выписка';
const importPath = '/finance/csv-imports';
const importErrors:Record<string,string> = {
  pdf_too_large:t('Файл PDF больше 25 МБ.'),
  pdf_too_many_pages:t('В PDF больше 100 страниц.'),
  pdf_content_too_large:t('Текст выписки превышает предел обработки PDF.'),
  pdf_extraction_timeout:t('Не удалось извлечь текст из PDF вовремя. Попробуйте выгрузить файл из банка ещё раз.'),
  pdf_encrypted:t('PDF защищён паролем. Сохраните копию без пароля и загрузите её.'),
  pdf_no_text:t('В PDF нет читаемого текста. Загрузите PDF с выделяемым текстом, CSV или TSV.'),
  statement_content_too_large:t('Выписка превышает предел обработки.'),
  invalid_csv:t('Не удалось прочитать таблицу. Проверьте формат CSV или TSV.'),
  invalid_pdf:t('Не удалось прочитать PDF. Загрузите исходную выписку из банка.'),
};
const statuses = {
  applied:t('Сохранён'), failed:t('Ошибка'), pending:t('Старый предпросмотр'), processing:t('Разбирается'),
};

function showError(error:unknown) {
  return error instanceof ApiError ? importErrors[error.code] ?? errorMessage(error) : errorMessage(error);
}

export function CsvImportButton({disabled,onTransactions}:{disabled:boolean;onTransactions:(path:string)=>void}) {
  const [open,setOpen]=useState(false);
  return <><button className="csv-open" type="button" disabled={disabled} onClick={()=>setOpen(true)}><FileSpreadsheet size={17}/>{t('Выписка CSV / PDF')}</button>
    {open&&<CsvImportDialog onClose={()=>setOpen(false)} onTransactions={onTransactions}/>}</>;
}

export function CsvImportDialog({onClose,onTransactions,defaultCurrency='PLN'}:{
  onClose:()=>void;onTransactions:(path:string)=>void;defaultCurrency?:string;
}) {
  const [file,setFile]=useState<File|null>(null);
  const [account,setAccount]=useState('');
  const [currency,setCurrency]=useState(defaultCurrency);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [statement,setStatement]=useState<Statement|null>(null);
  const [recent,setRecent]=useState<Statement[]>([]);
  const fileInput=useRef<HTMLInputElement>(null);
  const requestKey=useRef<string|null>(null);
  const submitting=useRef(false);
  const alive=useRef(true);
  const processing=statement?.status==='processing'?statement.id:null;
  const result=statement?.status==='applied'?statement.result:null;

  const reload=useCallback(async()=>{
    try {
      const {items}=await api<{items:Statement[]}>(importPath+'?summary=true');
      if(alive.current)setRecent(items);
    }catch(cause){if(alive.current)setError(showError(cause));}
  },[]);
  useEffect(()=>{
    alive.current=true;
    void reload();
    return ()=>{alive.current=false;};
  },[reload]);

  function choose(value:Statement) {
    setStatement(value);
    setError('');
    if(value.status==='applied'&&value.result?.added)window.dispatchEvent(new Event('lifehub:data-changed'));
  }

  useEffect(()=>{
    if(!processing)return;
    const controller=new AbortController();
    let timer:number;
    async function check() {
      try {
        const value=await api<Statement>(`${importPath}/${processing}?summary=true`,{signal:controller.signal});
        if(controller.signal.aborted)return;
        if(value.status!=='processing'){
          choose(value);
          void reload();
          return;
        }
        setError('');
      }catch(cause){
        if(controller.signal.aborted)return;
        setError(showError(cause));
        if(cause instanceof ApiError&&[403,404].includes(cause.status)){setStatement(null);return;}
      }
      timer=window.setTimeout(check,3000);
    }
    timer=window.setTimeout(check,1200);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[processing,reload]);

  async function openImport(id:string) {
    setBusy(true);
    setError('');
    try {
      const value=await api<Statement>(`${importPath}/${id}?summary=true`);
      if(alive.current)choose(value);
    }catch(cause){if(alive.current)setError(showError(cause));}
    finally{if(alive.current)setBusy(false);}
  }

  async function upload() {
    if(!file||submitting.current||busy||!/^[A-Z]{3}$/.test(currency))return;
    submitting.current=true;
    setBusy(true);
    setError('');
    try {
      const pdf=/\.pdf$/i.test(file.name);
      if(!/\.(csv|tsv|pdf)$/i.test(file.name))throw new Error(t('Выберите PDF, CSV или TSV.'));
      if(file.size>(pdf?25_000_000:512_000)){
        throw new Error(pdf?importErrors.pdf_too_large:t('Файл CSV или TSV больше 512 КБ.'));
      }
      const data=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result).split(',')[1]);
        reader.onerror=()=>reject(new Error(t('Не удалось прочитать файл.')));
        reader.readAsDataURL(file);
      });
      requestKey.current??=crypto.randomUUID();
      const value=await api<Statement>(pdf?'/finance/pdf-imports':importPath,{
        method:'POST',headers:{'Idempotency-Key':requestKey.current},
        body:{data,account:account.trim(),currency,consent:true,auto_apply:true},
      });
      if(alive.current){
        choose(value);
        setFile(null);
        if(fileInput.current)fileInput.current.value='';
        requestKey.current=null;
        void reload();
      }
    }catch(cause){
      if(cause instanceof ApiError&&cause.code==='csv_failed')requestKey.current=null;
      if(alive.current)setError(showError(cause));
    }finally{
      submitting.current=false;
      if(alive.current)setBusy(false);
    }
  }

  return <Modal title={t('Банковская выписка')}
    description={t('Загрузите выписку. Распознанные операции сразу появятся в «Финансах» с категориями.')}
    onClose={()=>{if(!busy)onClose();}} className="csv-modal">
    <div className="modal-body csv-body">
      <label>{t('Файл выписки')}
        <input ref={fileInput} type="file" accept=".csv,.tsv,.pdf,text/csv,text/tab-separated-values,application/pdf"
          disabled={busy} onChange={event=>{
            setFile(event.target.files?.[0]??null);
            setError('');
            requestKey.current=null;
          }}/>
      </label>
      <p className="csv-help">{t('PDF с выделяемым текстом до 25 МБ и 100 страниц. CSV и TSV до 512 КБ.')}</p>
      <details className="csv-details">
        <summary>{t('Параметры счёта')}</summary>
        <div className="csv-upload-grid">
          <label>{t('Название счёта (необязательно)')}
            <input maxLength={100} value={account} disabled={busy} placeholder={t('Например: mBank · основной')}
              onChange={event=>{setAccount(event.target.value);requestKey.current=null;}}/>
          </label>
          <label>{t('Валюта, если её нет в файле')}
            <input value={currency} maxLength={3} disabled={busy}
              onChange={event=>{setCurrency(event.target.value.toUpperCase());requestKey.current=null;}}/>
          </label>
        </div>
      </details>
      <p className="csv-help">{t('При импорте текст этого файла передаётся в OpenAI для распознавания операций и категорий.')}</p>
      <button className="button primary" disabled={busy||!file||!/^[A-Z]{3}$/.test(currency)} onClick={()=>void upload()}>
        {busy?<LoaderCircle size={16} className="spinner"/>:<FileSpreadsheet size={16}/>}
        {t('Импортировать операции')}
      </button>
      {error&&<p className="field-error" role="alert">{error}</p>}
      {processing&&<p role="status" className="csv-progress"><LoaderCircle size={18} className="spinner"/>
        {t('Выписка обрабатывается. Можно закрыть окно и вернуться к результату в списке импортов.')}
      </p>}
      {statement?.status==='failed'&&<p role="alert" className="field-error">{importErrors[statement.result?.error_code??'']??
        t('Не удалось закончить импорт. Операции не сохранены. Попробуйте загрузить выписку ещё раз.')}</p>}
      {statement?.status==='pending'&&<p className="csv-help">{t('Это старый предпросмотр. Загрузите файл ещё раз, чтобы импортировать операции автоматически.')}</p>}
      {result&&<section className="csv-result" aria-label={t('Результат импорта')}>
        <h3 role="status"><CheckCircle2 size={20}/>{t('Сохранено операций: {0}',result.added??0)}</h3>
        {Boolean(result.skipped_duplicates)&&<p>{t('Уже были в финансах: {0}',result.skipped_duplicates??0)}</p>}
        {Boolean(result.skipped_transfers)&&<p>{t('Переводы между своими счетами: {0}',result.skipped_transfers??0)}</p>}
        {Boolean(result.skipped_unrecognized)&&<p>{t('Не удалось сверить с выпиской: {0}',result.skipped_unrecognized??0)}</p>}
        {Object.entries(result.totals_minor??{}).map(([code,amounts])=>
          <p key={code}>{t('{0}: поступления {1}, расходы {2}',code,formatCents(BigInt(amounts.income)),formatCents(BigInt(amounts.expense)))}</p>)}
      </section>}
      {recent.length>0&&<details className="csv-details"><summary>{t('Последние импорты')}</summary>
        <div className="csv-recent">{recent.map(item=><button className="button secondary small"
          disabled={busy} key={item.id} onClick={()=>void openImport(item.id)}>
          {(item.account===defaults?t('Банковская выписка'):item.account)} · {item.source_format.toUpperCase()} · {statuses[item.status]}
        </button>)}</div>
      </details>}
    </div>
    <footer className="modal-footer">
      <button className="button secondary" disabled={busy} onClick={onClose}>{t('Закрыть')}</button>
      {result&&<button className="button primary" onClick={()=>{
        const latest=result.latest;
        const query=latest?'?'+new URLSearchParams({month:latest.day.slice(0,7),currency:latest.currency}):'';
        onClose();
        onTransactions('/modules/finance/transactions'+query);
      }}>{t('Открыть операции')}</button>}
    </footer>
  </Modal>;
}
