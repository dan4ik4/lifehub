import { t, locale, translate } from '../lib/language';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Plus,Check,ChevronLeft,ChevronRight,Link2,MoreHorizontal,Target,ArrowUpRight,LoaderCircle,CalendarDays} from 'lucide-react';
import {api,errorMessage} from '../lib/api';
import {dayDate,dayLabel,todayKey,shiftDay} from '../lib/dates';
import type {User,Notify} from '../lib/types';
import {Modal,ConfirmDialog,FormMore} from '../components/ui';
import {habitSchedule,dayStats,monthDays} from './habitStats';
import type {Habit,Checkin} from './habitStats';
import './goals-habits.css';
import {RecordDetail} from './details';
import {sections} from './schema';
import type {Row} from './schema';
type Goal={id:string;title:string;description:string;due_date:string|null;status:string;progress:number;version:number;target_value:string|null;current_value:string;total_value?:string;linked_value?:string;unit:string};
type Editor={kind:'habit';item?:Habit;goal?:string;preset?:string;weekdays?:number[]}|{kind:'goal';item?:Goal;preset?:string};
const weekdays=[t("Пн"),t("Вт"),t("Ср"),t("Чт"),t("Пт"),t("Сб"),t("Вс")];
const fmt=(n:unknown)=>Number(n||0).toLocaleString(locale,{maximumFractionDigits:2});
const label=(day:string)=>dayLabel(day);
const weekdayIndex=(day:string)=>(dayDate(day).getUTCDay()+6)%7;
async function all<T>(path:string,signal:AbortSignal){let items:T[]=[];for(let offset=0;;offset+=100){const r=await api<{items:T[];has_more:boolean}>(`${path}?limit=100&offset=${offset}`,{signal});items=[...items,...r.items];if(!r.has_more)return items;}}
export function GoalsHabits({user,notify,view,create,preset,onDaySelected,onOpenHabits}:{user:User;notify:Notify;view?:string;create?:string|null;preset?:string|null;onDaySelected:()=>void;onOpenHabits:()=>void}){
 const today=todayKey(user.timezone),pro=user.plan==='pro'||(user.plan==='trial'&&!!user.trial_ends&&Date.parse(user.trial_ends)>Date.now());
 const [day,setDay]=useState(today),[month,setMonth]=useState(today.slice(0,7)),[goals,setGoals]=useState<Goal[]>([]),[habits,setHabits]=useState<Habit[]>([]),[history,setHistory]=useState<Record<string,Checkin[]>>({});
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0),[add,setAdd]=useState(false),[archive,setArchive]=useState(false);
 const [detail,setDetail]=useState<Goal|null>(null);
 const [editor,setEditor]=useState<Editor|null>(null),[entry,setEntry]=useState<Habit|null>(null),[value,setValue]=useState(''),[remove,setRemove]=useState<Editor|null>(null);
 useEffect(()=>{

   if(create==='habit')setEditor(preset==='bedtime'
     ? {kind:'habit',preset:t('Сон до 23:30'),weekdays:[0,1,2,3,4]}
     : {kind:'habit'});
 },[create,preset]);
 const stats=view==='stats',firstHistoryDay=pro?undefined:shiftDay(today,-29);
 const sequence=useRef(0),refresh=useCallback(()=>setRevision(n=>n+1),[]);
 useEffect(()=>{window.addEventListener('lifehub:data-changed',refresh);return()=>window.removeEventListener('lifehub:data-changed',refresh);},[refresh]);
 useEffect(()=>{const c=new AbortController(),seq=++sequence.current;setLoading(true);setError('');
  (async()=>{try{const [g,h]=await Promise.all([all<Goal>('/goals',c.signal),all<Habit>('/habits',c.signal)]);
   const calendarMonth=stats?month:day.slice(0,7);
   const firstOfMonth=calendarMonth+'-01',lastOfMonth=monthDays(calendarMonth).at(-1)!;
   const start=stats?firstOfMonth:[firstOfMonth,shiftDay(day,-6)].sort()[0];
   const end=lastOfMonth<today?lastOfMonth:today;
   const from=firstHistoryDay&&firstHistoryDay>start?firstHistoryDay:start;
   const entries:Record<string,Checkin[]>={};
   const active=h.filter(habit=>!habit.archived);
   for(let i=0;i<active.length;i+=8){await Promise.all(active.slice(i,i+8).map(async habit=>{entries[habit.id]=from>end?[]:(await api<{items:Checkin[]}>(`/habits/${habit.id}/checkins?from=${from}&to=${end}`,{signal:c.signal})).items;}));}
   if(seq===sequence.current){setGoals(g);setHabits(h);setHistory(entries);}
  }catch(e){if(!c.signal.aborted)setError(errorMessage(e));}finally{if(!c.signal.aborted)setLoading(false);}})();return()=>c.abort();
 },[day,month,stats,revision,firstHistoryDay,today]);
 async function act(work:()=>Promise<unknown>,message:string){setBusy(true);setError('');try{await work();notify(message);refresh();return true;}catch(e){setError(errorMessage(e));return false;}finally{setBusy(false);}}
 async function mark(h:Habit,v:number){return act(()=>api(`/habits/${h.id}/checkins`,{method:'POST',body:{day,value:v,version:h.version}}),v?t("Прогресс сохранён"):t("Отметка отменена"));}
 const active=habits.filter(h=>!h.archived).map(habit=>({habit,scheduled:habitSchedule(habit,user.timezone)}));
 const due=active.filter(({scheduled})=>scheduled(day,today));
 const cards=view==='habits'?[...due,...active.filter(({scheduled})=>!scheduled(day,today))]:due;
 const summary=dayStats(habits,history,day,today,user.timezone);
 const visibleGoals=goals.filter(g=>g.status==='active'),days=monthDays(month);
 const week=Array.from({length:7},(_,i)=>shiftDay(day,i-6)),cardMonth=monthDays(day.slice(0,7));
 const getValue=(h:Habit,d=day)=>Number(history[h.id]?.find(c=>c.day===d)?.value||0);
 const logHabit=(habit:Habit,suggestTarget=false)=>{
   const recorded=getValue(habit);
   if(habit.kind==='boolean')void mark(habit,recorded>=Number(habit.target)?0:1);
   else{setValue(String(recorded||(suggestTarget?Number(habit.target):0)));setEntry(habit);setError('');}
 };
 const openHabit=(h:Habit)=>{setEditor({kind:'habit',item:h});setError('');};
 const openGoal=(g:Goal)=>{setEditor({kind:'goal',item:g});setError('');};
 return <section className="gh life-goals" data-view={view??'today'} aria-label={t("Цели и привычки")}>
  {!stats&&<>
  <div className="gh-toolbar"><div><button className="button primary" onClick={()=>setAdd(true)}><Plus size={17}/>{t("Добавить")}</button></div></div>
  {error&&!editor&&!entry&&<div role="alert" className="gh-error">{error}<button className="text-button" onClick={refresh}>{t("Повторить")}</button></div>}
  {!view&&<div className="gh-day"><div><span className="eyebrow">{day===today?t("СЕГОДНЯ"):label(day)}</span><h2>{loading?t("Загружаю ваш день…"):summary.due?t("{0} из {1} привычек выполнено", summary.done, summary.due):t("День в вашем ритме")}</h2><p>{summary.due&&summary.done===summary.due?t("Всё на сегодня сделано. Хорошая работа."):t("Каждая отметка — ещё один небольшой шаг вперёд.")}</p><div className="gh-track" role="progressbar" aria-label={t("Выполнение привычек")} aria-valuenow={summary.percent||0} aria-valuemin={0} aria-valuemax={100}><i style={{width:`${summary.percent||0}%`}}/></div></div><span className="gh-percent">{summary.percent??0}<small>%</small></span></div>}
  {view!=='goals'&&<><div className="gh-section-head"><h2>{t("Привычки")}</h2><div className="gh-date"><button className="icon-button" aria-label={t("Предыдущий день")} disabled={loading||busy||!!firstHistoryDay&&day<=firstHistoryDay} onClick={()=>setDay(shiftDay(day,-1))}><ChevronLeft size={18}/></button><label><span className="sr-only">{t("Дата привычек")}</span><input type="date" max={today} min={firstHistoryDay} value={day} onChange={e=>{if(e.target.value&&e.target.validity.valid)setDay(e.target.value);}}/></label><button className="icon-button" aria-label={t("Следующий день")} disabled={day>=today||loading||busy} onClick={()=>setDay(shiftDay(day,1))}><ChevronRight size={18}/></button></div></div>
  <div className="gh-habits" aria-busy={loading}>
   {!loading&&!cards.length&&<div className="gh-empty"><Target size={28}/><h3>{active.length?t("На этот день ничего не запланировано"):t("Начните с одной привычки")}</h3>
     {active.length?<button className="text-button" type="button" onClick={onOpenHabits}>{t('Показать все привычки')}</button>:<p>{t("Например, читать 10 минут или гулять после обеда.")}</p>}</div>}
   {cards.map(({habit:h,scheduled})=>{
     const v=getValue(h),goal=goals.find(g=>g.id===h.goal_id);
     const stateFor=(key:string)=>!scheduled(key,today)?'off':firstHistoryDay&&key<firstHistoryDay?'unavailable':getValue(h,key)>=Number(h.target)?'done':'planned';
     const state=stateFor(day),done=state==='done',canMark=done||state==='planned';
     const states={off:t('не запланировано'),unavailable:t('История за этот день недоступна.'),done:t('выполнено'),planned:t('не выполнено')};
     return <article className={`gh-habit ${done?'gh-done':''}`} key={h.id}>
       {canMark?<button className="gh-check" type="button" aria-label={`${done?t("Отменить отметку"):t("Отметить")}: ${h.title}`} aria-pressed={done} disabled={busy||loading}
         onClick={()=>logHabit(h)}>
         {done?<Check size={23}/>:h.kind==='boolean'?null:<Plus size={20}/>}</button>
         :<span className="gh-check gh-check-off" aria-hidden="true"><CalendarDays size={20}/></span>}
       <div className="gh-habit-copy"><h3>{h.title}</h3><p>{state==='off'?t('На этот день нет плана.'):state==='unavailable'?states.unavailable:
         h.kind==='boolean'?(done?t("Выполнено"):t("Один шаг сегодня")):`${fmt(v)} / ${fmt(h.target)} ${h.unit}`}</p>
         {goal&&<button className="gh-link" type="button" onClick={()=>openGoal(goal)}><Link2 size={13}/>{h.contributes?t("Вклад в цель: "):t("Помогает цели: ")}{goal.title}<ArrowUpRight size={12}/></button>}
       </div>
       <div className="gh-week" role="group" aria-label={t("Последние семь дней")}>
         {week.map(key=>{const state=stateFor(key);return <span key={key} title={`${label(key)}: ${states[state]}`}
           className={state==='done'?'yes':state==='planned'?'no':'off'}>{weekdays[weekdayIndex(key)]}<i>{state==='done'&&<Check size={12}/>}</i></span>;})}
       </div>
       <div className="life-habit-month" role="group" aria-label={t("Отметки за месяц")}>
         <small><time dateTime={day.slice(0,7)}>{dayLabel(cardMonth[0],{month:'long',year:'numeric'})}</time></small>
         <div>{cardMonth.map((key,index)=>{const state=stateFor(key);return <i key={key} style={index===0?{gridColumnStart:weekdayIndex(key)+1}:undefined}
           data-state={state} title={`${label(key)}: ${states[state]}`}/>;})}</div>
       </div>
       <button className="icon-button" type="button" aria-label={t("Настроить привычку {0}", h.title)} onClick={()=>openHabit(h)}><MoreHorizontal size={20}/></button>
     </article>;
   })}
  </div>
  </>}
  {view==='goals'&&<><div className="gh-section-head"><div><h2>{t("Ваши цели")}</h2><p>{t("Видно, ради чего вы делаете эти шаги.")}</p></div></div>
  <div className="gh-goals">{!loading&&<div className="gh-empty life-goal-templates"><h3>{t("Новая цель")}</h3><p>{t("Выберите направление, чтобы начать.")}</p>
    {["Прочитать 12 книг","Собрать финансовую подушку","Пробежать 10 км"].filter(preset=>!visibleGoals.some(goal=>
      [preset,translate('en',preset)].some(title=>goal.title.trim().toLowerCase()===title.toLowerCase())
    )).map(preset=><button className="button secondary" key={preset} onClick={()=>setEditor({kind:'goal',preset:t(preset)})}>{t(preset)}<Plus size={15}/></button>)}
    <button className="button secondary" onClick={()=>setEditor({kind:'goal'})}>{t("Своя цель")}<Plus size={15}/></button></div>}{visibleGoals.map(g=>{const linked=habits.filter(h=>h.goal_id===g.id&&!h.archived),next=Math.min(100,(Math.floor(g.progress/25)+1)*25);return <article key={g.id} className="gh-goal"><button className="gh-goal-title" onClick={()=>openGoal(g)}><span className="gh-target"><Target size={21}/></span><h3>{g.title}</h3><ArrowUpRight size={18}/></button><div className="gh-goal-amount">{g.target_value?<><strong>{fmt(g.total_value??g.current_value)}</strong> / {fmt(g.target_value)} {g.unit}</>:<><strong>{g.progress}%</strong> {t("пути пройдено")}</>}<span>{g.target_value?`${g.progress}%`:''}</span></div><div className="gh-track"><i style={{width:`${g.progress}%`}}/></div><p className="gh-milestone">{g.progress>=100?t("Результат достигнут — можно завершить цель."):g.target_value?t("Ближайший рубеж: {0} {1}", fmt(Number(g.target_value)*next/100), g.unit):t("Ближайший рубеж: {0}%", next)}{g.due_date&&t(" · до {0}", label(g.due_date))}</p><div className="gh-goal-links">{linked.map(h=><div className="gh-linked-habit" key={h.id}>
      <button className="gh-link" type="button" aria-label={t("Настроить привычку: {0}",h.title)} onClick={()=>openHabit(h)}><Link2 size={14}/>{h.title}</button>
      <button className="button secondary" type="button" disabled={busy||loading||!due.some(({habit})=>habit.id===h.id)||!!firstHistoryDay&&day<firstHistoryDay}
        onClick={()=>logHabit(h,true)}>{h.kind==='boolean'&&getValue(h)>=1?t("Отменить отметку"):t("Отметить за {0}",label(day))}</button>
      <small>{h.contributes?t("Отметки учитываются в прогрессе цели."):g.target_value?t("Включите учёт в настройках количественной привычки с той же единицей."):t("Для учёта суммы задайте числовую цель и количественную привычку с той же единицей.")}</small>
    </div>)}{!linked.length&&<span>{t("Привычка поможет двигаться регулярно.")}</span>}<button className="text-button" disabled={!pro} title={!pro?t("Связь с целью доступна в Pro"):undefined} onClick={()=>{setEditor({kind:'habit',goal:g.id});setError('');}}>{pro?t("+ Привычка для этой цели"):t("Связать привычку · Pro")}</button></div></article>;})}</div>
  </>}
  {(view==='habits'?habits.some(h=>h.archived):view==='goals'&&goals.some(g=>g.status!=='active'))&&<><button className="text-button gh-archive" onClick={()=>setArchive(!archive)}>{archive?t("Скрыть"):t("Завершённое и архив")}</button>{archive&&<div className="gh-other">{view==='habits'&&habits.filter(h=>h.archived).map(h=><button key={h.id} onClick={()=>openHabit(h)}>{h.title}<small>{t("Привычка в архиве")}</small></button>)}{view==='goals'&&goals.filter(g=>g.status!=='active').map(g=><button key={g.id} onClick={()=>openGoal(g)}>{g.title}<small>{g.status==='completed'?t("Цель достигнута"):t("Цель отложена")}</small></button>)}</div>}</>}
  {add&&<Modal title={t("Что добавим?")} onClose={()=>setAdd(false)}><div className="gh-add"><button onClick={()=>{setAdd(false);setEditor({kind:'habit'});setError('');}}><Check size={25}/><strong>{t("Привычку")}</strong><span>{t("Небольшое действие, которое повторяется")}</span></button><button onClick={()=>{setAdd(false);setEditor({kind:'goal'});setError('');}}><Target size={25}/><strong>{t("Цель")}</strong><span>{t("Результат, к которому хочется прийти")}</span></button></div></Modal>}
  {editor&&<EditorForm editor={editor} goals={goals} pro={pro} busy={busy} error={error} onClose={()=>!busy&&setEditor(null)} onDetails={()=>{if(editor.kind==='goal'&&editor.item){setDetail(editor.item);setEditor(null);}}} onDelete={()=>{setRemove(editor);setEditor(null);}} onSave={async body=>{const path=editor.kind==='habit'?'/habits':'/goals';if(await act(()=>api(path+(editor.item?'/'+editor.item.id:''),{method:editor.item?'PATCH':'POST',body}),editor.item?t("Изменения сохранены"):t("Добавлено")))setEditor(null);}}/>}
  {detail&&<RecordDetail section={sections.goals_habits.find(s=>s.key==='goals')!} initial={detail as unknown as Row} user={user} notify={notify} onClose={()=>{setDetail(null);refresh();}}/>}
  {entry&&<Modal title={entry.title} className="entry-form theme-habits" description={t("Результат за {0}", label(day))} onClose={()=>!busy&&setEntry(null)}><form className="gh-form" onSubmit={async e=>{e.preventDefault();if(await mark(entry,Number(value)))setEntry(null);}}><label>{t("Всего за день")}{entry.unit?` (${entry.unit})`:''}<input type="number" min="0" max="9999999999" step="0.0001" required value={value} onChange={e=>setValue(e.target.value)}/></label><p>{t("План —")} {fmt(entry.target)} {entry.unit}{t(". Можно записать часть или поставить 0, чтобы отменить отметку.")}</p>{entry.contributes&&<p className="gh-hint">{t("Разница автоматически обновит вклад в связанную цель.")}</p>}{error&&<p role="alert" className="field-error">{error}</p>}<button className="button primary" disabled={busy}>{busy?<LoaderCircle size={16} className="spinner"/>:<Check size={16}/>}{t("Сохранить")}</button></form></Modal>}
  {remove?.item&&<ConfirmDialog title={t("Удалить {0}?", remove.kind==='habit'?t("привычку"):t("цель"))} description={remove.kind==='habit'?t("Привычка исчезнет из трекера. Её вклад в связанную цель также будет исключён."):t("Цель исчезнет из списка. Связанные привычки сохранятся.")} onClose={()=>setRemove(null)} onConfirm={async()=>{await api(`/${remove.kind==='habit'?'habits':'goals'}/${remove.item!.id}?version=${remove.item!.version}`,{method:'DELETE'});notify(t("Удалено"));refresh();}}/>}
  </>}
  {stats&&<section className="life-habit-statistics" aria-label={t("Ваш месяц")}><div className="gh-stat-body"><label className="gh-month">{t("Месяц")}<input type="month" max={today.slice(0,7)} min={pro?undefined:shiftDay(today,-29).slice(0,7)} value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label>{loading?<p role="status">{t("Загружаю статистику…")}</p>:error?<p role="alert">{error}</p>:<><div className="gh-calendar">{weekdays.map(w=><span className="gh-weekday" key={w}>{w}</span>)}{Array.from({length:weekdayIndex(month+'-01')},(_,i)=><span key={'blank'+i}/>)}{days.map(d=>{const s=dayStats(habits,history,d,today,user.timezone),unavailable=!pro&&d<shiftDay(today,-29),p=unavailable?null:s.percent;return <button key={d} disabled={d>today||unavailable} title={p===null?t("Нет запланированных привычек"):t("{0} из {1}", s.done, s.due)} className={`gh-cell ${p===null?'neutral':p===100?'green':p>=60?'yellow':p>=30?'orange':'red'}`} onClick={()=>{setDay(d);onDaySelected();}}><b>{Number(d.slice(-2))}</b><span>{p===null?'—':`${p}%`}</span></button>;})}</div><div className="gh-legend"><span>{t("Меньше")}</span><i className="red"/><i className="orange"/><i className="yellow"/><i className="green"/><span>{t("Всё выполнено")}</span></div><h3>{t("По дням")}</h3><svg className="gh-chart" viewBox="0 0 620 110" role="img" aria-label={t("График процента выполнения привычек за месяц")}>{days.map((d,i)=>{const s=dayStats(habits,history,d,today,user.timezone),p=!pro&&d<shiftDay(today,-29)?null:s.percent;return p===null?null:<rect key={d} x={i*20+3} y={100-p*.85} width="12" height={Math.max(2,p*.85)} rx="4" fill="currentColor"><title>{label(d)}: {p}%</title></rect>;})}</svg><h3>{t("По привычкам")}</h3>{active.map(({habit:h,scheduled})=>{const scheduledDays=days.filter(d=>scheduled(d,today)&&(!firstHistoryDay||d>=firstHistoryDay)),done=scheduledDays.filter(d=>getValue(h,d)>=Number(h.target)).length,p=scheduledDays.length?Math.round(100*done/scheduledDays.length):0;return <div className="gh-stat-row" key={h.id}><div><strong>{h.title}</strong><span>{done} {t("из")} {scheduledDays.length} · {p}%</span></div><div className="gh-track"><i style={{width:`${p}%`}}/></div></div>;})}<p className="gh-footnote">{t("Будущие дни и дни без плана не снижают результат. Расчёт по текущему расписанию активных привычек.")}{!pro?t(" В Free доступна история последних 30 дней."):''}</p></>}</div></section>}
 </section>;
}
function EditorForm({editor,goals,pro,busy,error,onClose,onSave,onDelete,onDetails}:{editor:Editor;goals:Goal[];pro:boolean;busy:boolean;error:string;onClose:()=>void;onSave:(body:unknown)=>Promise<void>;onDelete:()=>void;onDetails:()=>void}){
 const h=editor.kind==='habit'?editor.item:undefined,g=editor.kind==='goal'?editor.item:undefined;
 const parentGoal=editor.kind==='habit'&&!h&&pro?goals.find(g=>g.id===editor.goal&&g.target_value&&g.unit):undefined;
 const [title,setTitle]=useState(editor.item?.title||editor.preset||''),[kind,setKind]=useState(h?.kind||(parentGoal?'count':'boolean')),[target,setTarget]=useState(String(h?.target||g?.target_value||'')),[unit,setUnit]=useState(h?.unit||g?.unit||parentGoal?.unit||''),[days,setDays]=useState(h?.weekdays ?? (editor.kind === 'habit' ? editor.weekdays : undefined) ?? [0,1,2,3,4,5,6]),[goal,setGoal]=useState(h?.goal_id||(editor.kind==='habit'?editor.goal:'')||''),[contributes,setContributes]=useState(h?.contributes??Boolean(parentGoal)),[numeric,setNumeric]=useState(!!g?.target_value),[current,setCurrent]=useState(g?.current_value||'0'),[description,setDescription]=useState(g?.description||''),[due,setDue]=useState(g?.due_date||''),[progress,setProgress]=useState(g?.progress||0),[status,setStatus]=useState(g?.status||'active'),[archived,setArchived]=useState(h?.archived||false),[reminder,setReminder]=useState(h?.reminder_time||'');
 const isHabit=editor.kind==='habit';
 const selected=goals.find(g=>g.id===goal);
 const canContribute=kind!=='boolean'&&!!selected?.target_value&&unit===selected.unit;
 const scheduleHint=days.length===7?t("Каждый день"):days.map(day=>weekdays[day]).join(', ')||t("Выберите хотя бы один день.");
 const dialogTitle=editor.item?(isHabit?t("Ваша привычка"):t("Ваша цель")):(isHabit?t("Новая привычка"):t("Новая цель"));
 const measurement=kind!=='boolean'&&<div className="gh-fields">
   <label>{t("План на день")}<input required type="number" min="0.0001" max="9999999999" step="0.0001" value={target} onChange={e=>setTarget(e.target.value)}/></label>
   <label>{t("Единица")}<input required maxLength={40} placeholder={kind==='duration'?t("мин"):'zł'} value={unit} onChange={e=>setUnit(e.target.value)}/></label>
 </div>;
 return <Modal title={dialogTitle} onClose={onClose} className="entry-form theme-habits">
   <form className="gh-form modal-body" onSubmit={e=>{
     e.preventDefault();
     if (busy) return;
     void onSave(isHabit?{
       title,kind,target:kind==='boolean'?1:Number(target),unit,weekdays:days,goal_id:goal||null,
       contributes:contributes&&canContribute,archived,reminder_time:reminder||null,...(h?{version:h.version}:{})
     }:{title,description,due_date:due||null,status,progress,target_value:numeric?Number(target):null,
       current_value:numeric?Number(current):0,unit:numeric?unit:'',...(g?{version:g.version}:{})});
   }}>
     <label>{isHabit?t("Что будете делать?"):t("Чего хотите достичь?")}
       <input required maxLength={300} placeholder={isHabit?t("Например, читать перед сном"):t("Например, накопить на поездку")}
         value={title} onChange={e=>setTitle(e.target.value)}/>
     </label>
     {parentGoal&&measurement}
     <FormMore hint={isHabit?scheduleHint:undefined}>
       {isHabit?<><label>{t("Как отмечать")}
         <select value={kind} onChange={e=>setKind(e.target.value)}>
           <option value="boolean">{t("Галочкой — сделано")}</option>
           <option value="count">{t("Количество — сумма, страницы, шаги")}</option>
           <option value="duration">{t("Время — минуты, часы")}</option>
         </select>
       </label>
       {!parentGoal&&measurement}
       <fieldset><legend>{t("Когда повторять")}</legend>
         <div className="gh-days">{weekdays.map((w,i)=><button type="button" aria-pressed={days.includes(i)} key={w}
           onClick={()=>setDays(days.includes(i)?days.filter(n=>n!==i):[...days,i].sort())}>{w}</button>)}</div>
         {!days.length&&<small>{t("Выберите хотя бы один день.")}</small>}
       </fieldset>
       <label>{t("Напомнить в")}<input type="time" value={reminder} onChange={e=>setReminder(e.target.value)}/></label>
       <div className="gh-link-box"><Link2 size={20}/><div>
         <label>{t("Помогает цели")}
           <select disabled={!pro} value={goal} onChange={e=>{setGoal(e.target.value);setContributes(false);}}>
             <option value="">{t("Без связи")}</option>
             {goals.map(g=><option value={g.id} key={g.id}>{g.title}</option>)}
           </select>
         </label>
         {!pro&&<small>{t("Связь с целью доступна в Pro.")}</small>}
         {goal&&(canContribute?
           <label className="gh-checkbox"><input type="checkbox" checked={contributes} onChange={e=>setContributes(e.target.checked)}/>{t("Учитывать отмеченное количество в прогрессе цели")}</label>
           :<p>{t("Связь показывает смысл привычки. Для автоматического вклада выберите количество и ту же единицу, что у цели")}{selected?.unit?`: ${selected.unit}`:'.'}</p>)}
         {contributes&&canContribute&&<small>{t("Учитываются все сохранённые отметки этой привычки. Исправление отметки пересчитает вклад. При удалении или отключении связи вклад исключается.")}</small>}
       </div></div>
       {h&&<label className="gh-checkbox"><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/>{t("Приостановить привычку")}</label>}
       </>:<>
       <label>{t("Как измерять результат")}
         <select value={numeric?'number':'simple'} onChange={e=>setNumeric(e.target.value==='number')}>
           <option value="simple">{t("Простая цель — отмечу прогресс сам")}</option>
           <option value="number">{t("Сумма или количество")}</option>
         </select>
       </label>
       {numeric?<div className="gh-fields">
         <label>{t("Хочу достичь")}<input required type="number" min="0.0001" max="9999999999" step="0.0001" value={target} onChange={e=>setTarget(e.target.value)}/></label>
         <label>{t("Единица")}<input required maxLength={40} placeholder={t("zł, км, страниц")} value={unit} onChange={e=>setUnit(e.target.value)}/></label>
         <label>{t("Уже есть — без вклада привычек")}<input required type="number" min="0" max="9999999999" step="0.0001" value={current} onChange={e=>setCurrent(e.target.value)}/></label>
         {g&&Number(g.linked_value)>0&&<small>{t("Ещё")} {fmt(g.linked_value)} {g.unit} {t("добавляют привычки. Вклад учитывается отдельно.")}</small>}
       </div>:g&&<label>{t("Пройдено:")} {progress}%<input type="range" min="0" max="100" value={progress} onChange={e=>setProgress(Number(e.target.value))}/></label>}
       <label>{t("Что будет считаться успехом")}<textarea rows={2} maxLength={20000} value={description} onChange={e=>setDescription(e.target.value)}/></label>
       <label>{t("Срок")}<input type="date" value={due} onChange={e=>setDue(e.target.value)}/></label>
       {g&&pro&&<button type="button" className="text-button" onClick={onDetails}>{t("Открыть этапы и связи")}</button>}
       {g&&<label>{t("Состояние")}<select value={status} onChange={e=>setStatus(e.target.value)}>
         <option value="active">{t("Двигаюсь к цели")}</option><option value="completed">{t("Цель достигнута")}</option>
         <option value="cancelled">{t("Отложить")}</option>
       </select></label>}
       </>}
     </FormMore>
     {error&&<p role="alert" className="field-error">{error}</p>}
     <div className="gh-form-footer">
       {editor.item&&<button type="button" className="text-button" disabled={busy} onClick={onDelete}>{t("Удалить")}</button>}
       <button className="button primary" disabled={busy||(isHabit&&!days.length)}>{busy?<LoaderCircle className="spinner" size={16}/>:<Check size={16}/>}{t("Сохранить")}</button>
     </div>
   </form>
 </Modal>;
}
