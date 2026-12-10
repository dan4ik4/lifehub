import { t } from '../lib/language';
import type {DragEvent} from 'react';
import { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { dateKey, dayLabel, minutesOfDay, monthDays, parts, shiftDay, todayKey, weekDays, zonedISO } from '../lib/dates';
import type { CalendarEvent, CalendarRange, Task, TaskOccurrence } from '../lib/types';

interface Block { id: string; title: string; start: number; end: number; kind: 'task' | 'event'; event?: CalendarEvent; task?: Task; occurrence?: TaskOccurrence; completed?: boolean; point?: boolean; offset?: string; color: number }

/** Events and interval tasks occupy [start, end); single-time tasks are points. */
export function intervalOccupiesDay(startAt: string, endAt: string, day: string, timezone: string) {
  const start = Date.parse(startAt), end = Date.parse(endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return false;
  if (start === end) return dateKey(startAt, timezone) === day;
  return dateKey(startAt, timezone) <= day && dateKey(new Date(end - 1), timezone) >= day;
}

export function eventOccupiesDay(event: CalendarEvent, day: string, timezone: string) {
  return intervalOccupiesDay(event.start_at, event.end_at, day, event.all_day ? event.timezone : timezone);
}

export function taskOccupiesDay(task: Task, occurrence: TaskOccurrence, day: string, timezone: string) {
  const start = occurrence.effective_start_at || occurrence.effective_due_at;
  const end = occurrence.effective_due_at || start;
  return !!start && !!end && intervalOccupiesDay(start, end, day, task.all_day ? task.timezone : timezone);
}

function minutePosition(value: string, timezone: string) {
  const local = parts(value, timezone);
  return Number(local.hour) * 60 + Number(local.minute) + Number(local.second) / 60;
}

function offsetSeconds(at: number, timezone: string) {
  const wholeSecond = Math.floor(at / 1000) * 1000;
  const local = parts(new Date(wholeSecond), timezone);
  return (Date.UTC(+local.year, +local.month - 1, +local.day, +local.hour, +local.minute, +local.second) - wholeSecond) / 1000;
}

function offsetLabel(at: Date, timezone: string) {
  return new Intl.DateTimeFormat('en', { timeZone: timezone, timeZoneName: 'shortOffset' })
    .formatToParts(at).find(part => part.type === 'timeZoneName')?.value || timezone;
}

function clipInterval(startAt: string, endAt: string, timezone: string, dayStart: number, dayEnd: number) {
  const point = Date.parse(startAt) === Date.parse(endAt);
  if (point) {
    const start = minutePosition(startAt, timezone);
    return [{ start, end: Math.min(1440, start + 30), point }];
  }
  const from = Math.max(dayStart, Date.parse(startAt)), to = Math.min(dayEnd, Date.parse(endAt));
  if (to <= from) return [];
  const segments = [{ from, to }];
  const firstOffset = offsetSeconds(from, timezone);
  if (firstOffset !== offsetSeconds(to - 1, timezone)) {
    // A 24-hour wall-clock grid contains a gap in spring and a repeated hour
    // in autumn. Split at the transition rather than giving a block a negative
    // duration or occupying a nonexistent local hour.
    let low = Math.floor(from / 1000), high = Math.floor((to - 1) / 1000);
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (offsetSeconds(middle * 1000, timezone) === firstOffset) low = middle + 1;
      else high = middle;
    }
    const transition = low * 1000;
    segments.splice(0, 1, { from, to: transition }, { from: transition, to });
  }
  return segments.filter(segment => segment.to > segment.from).map(segment => {
    const start = minutePosition(new Date(segment.from).toISOString(), timezone);
    return { start, end: Math.min(1440, start + (segment.to - segment.from) / 60_000), point,
      offset: segments.length > 1 ? offsetLabel(new Date(segment.from), timezone) : undefined };
  });
}

export function calendarOffsetLabel(day: string, timezone: string) {
  // Local noon avoids a midnight transition and uses the date being viewed.
  const at = new Date(zonedISO(day, '12:00', timezone));
  return offsetLabel(at, timezone);
}

export function calendarWeekLabel(first: string, last: string) {
  if (first.slice(0, 4) !== last.slice(0, 4)) {
    const fullDate: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };
    return `${dayLabel(first, fullDate)} — ${dayLabel(last, fullDate)}`;
  }
  const firstOptions: Intl.DateTimeFormatOptions = first.slice(0, 7) === last.slice(0, 7) ? { day: 'numeric' } : { day: 'numeric', month: 'long' };
  return `${dayLabel(first, firstOptions)} — ${dayLabel(last)}`;
}

function blockTime(minutes: number) {
  const rounded = Math.max(0, Math.min(1440, Math.floor(minutes)));
  return `${String(Math.floor(rounded / 60)).padStart(2, '0')}:${String(rounded % 60).padStart(2, '0')}`;
}

function blockLabel(block: Block) {
  const times = block.point ? blockTime(block.start) : `${blockTime(block.start)} — ${blockTime(block.end)}`;
  return block.offset ? `${times} (${block.offset})` : times;
}

export function calendarDayBlocks(day: string, timezone: string, calendar: CalendarRange | null, tasks: Task[]): Block[] {
  const tasksById = new Map(tasks.map(task => [task.id, task]));
  const dayStart = Date.parse(zonedISO(day, '00:00', timezone)), dayEnd = Date.parse(zonedISO(shiftDay(day, 1), '00:00', timezone));
  const events: Block[] = (calendar?.events || []).filter(event => !event.all_day && eventOccupiesDay(event, day, timezone)).flatMap(event => clipInterval(event.start_at, event.end_at, timezone, dayStart, dayEnd).map((segment, index) => ({
    id: `${event.id}:${event.occurrence_at}:${index}`, title: event.title,
    ...segment, kind: 'event' as const, event,
    color: Array.from(event.id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 3,
  })));
  const timedTasks: Block[] = [];
  for (const occurrence of calendar?.tasks || []) {
    const task = tasksById.get(occurrence.task_id);
    if (!task || task.all_day || !taskOccupiesDay(task, occurrence, day, timezone)) continue;
    const start = occurrence.effective_start_at || occurrence.effective_due_at!;
    const end = occurrence.effective_due_at || start;
    timedTasks.push(...clipInterval(start, end, timezone, dayStart, dayEnd).map((segment, index) => ({ id: `${task.id}:${occurrence.occurrence_at}:${index}`, title: task.title,
      ...segment, kind: 'task' as const, task, occurrence,
      completed: occurrence.status === 'completed', color: 3 })));
  }
  return [...events, ...timedTasks];
}
export function layoutBlocks<T extends { start: number; end: number }>(
  blocks: T[], minimumHeight = 0,
): (T & { lane: number; lanes: number })[] {
  const sorted = [...blocks].sort((a, b) => a.start - b.start || b.end - a.end), result: (T & { lane: number; lanes: number })[] = [];
  let group: T[] = [], groupEnd = -1;
  const endOf = (block:T) => Math.max(block.end, block.start + minimumHeight);
  function flush() { const ends: number[] = []; const laid = group.map(block => { let lane = ends.findIndex(end => end <= block.start); if (lane < 0) lane = ends.length; ends[lane] = endOf(block); return { ...block, lane }; }); result.push(...laid.map(block => ({ ...block, lanes: ends.length }))); group = []; }
  for (const block of sorted) { if (group.length && block.start >= groupEnd) flush(); group.push(block); groupEnd = group.length === 1 ? endOf(block) : Math.max(groupEnd, endOf(block)); }
  if (group.length) flush(); return result;
}
export function CalendarView({ selected, onSelect, timezone, calendar, tasks, onEvent, onTask, onCreate, onMove }: {
  selected: string; onSelect: (day: string) => void; timezone: string; calendar: CalendarRange | null; tasks: Task[];
  onEvent: (event: CalendarEvent) => void; onTask: (task: Task, occurrence?: TaskOccurrence) => void;
  onCreate: (day: string, time?: string) => void; onMove?:(event:CalendarEvent,day:string,time:string)=>void;
}) {
  const [view, setView] = useState<'agenda' | 'day' | 'week' | 'month'>(() => window.innerWidth < 800 ? 'agenda' : 'week');
  useEffect(()=>{
    const shortcuts=(event:KeyboardEvent)=>{
      if(event.ctrlKey||event.metaKey||event.altKey||document.querySelector('dialog[open]')||
        (event.target instanceof HTMLElement&&(event.target.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName))))return;
      const key=event.key.toLowerCase();
      if(key==='t')onSelect(todayKey(timezone));
      if(key==='d')setView('day');
      if(key==='w')setView('week');
      if(key==='m')setView('month');
    };
    window.addEventListener('keydown',shortcuts);
    return ()=>window.removeEventListener('keydown',shortcuts);
  },[onSelect,timezone]);
  const dragged=useRef<CalendarEvent|null>(null);
  const beginDrag=(event:DragEvent<HTMLElement>,value:CalendarEvent)=>{
    dragged.current=value;
    event.dataTransfer.effectAllowed='move';
    event.dataTransfer.setData('text/plain',value.title);
  };
  const drop=(event:DragEvent<HTMLDivElement>,day:string)=>{
    const moved=dragged.current;
    if(!moved||!onMove)return;
    event.preventDefault();dragged.current=null;
    const offset=Math.max(0,Math.min(1425,Math.floor((event.clientY-event.currentTarget.getBoundingClientRect().top)/15)*15));
    onMove(moved,day,String(Math.floor(offset/60)).padStart(2,'0')+':'+String(offset%60).padStart(2,'0'));
  };
  const scroll = useRef<HTMLDivElement>(null);
  const days = view === 'day' ? [selected] : weekDays(selected), today = todayKey(timezone);
  const scrolled = useRef('');
  useEffect(() => {
    const key = `${view}:${selected}:${timezone}`;
    if (!calendar || !scroll.current || scrolled.current === key) return;
    const starts = days.flatMap(day => calendarDayBlocks(day, timezone, calendar, tasks).map(b => b.start));
    scroll.current.scrollTop = starts.length ? Math.max(0, Math.floor(Math.min(...starts) / 60) * 60 - 60) : 8 * 60;
    scrolled.current = key;
  }, [view, selected, timezone, calendar, tasks]);
  const getEvents = (day: string) => (calendar?.events || []).filter(event => eventOccupiesDay(event, day, timezone));
  const getTasks = (day: string) => (calendar?.tasks || []).map(occurrence => ({ occurrence, task: tasks.find(task => task.id === occurrence.task_id) }))
    .filter((item): item is { occurrence: TaskOccurrence; task: Task } => Boolean(item.task) && taskOccupiesDay(item.task!, item.occurrence, day, timezone));
  const changePeriod = (direction:number) => {
    if (view==='month') {
      const [year,month] = selected.split('-').map(Number);
      onSelect(new Date(Date.UTC(year,month-1+direction,1)).toISOString().slice(0,10));
    } else {
      onSelect(shiftDay(selected,direction*(view==='week'?7:1)));
    }
  };
  const title = view==='month' ? dayLabel(selected,{month:'long',year:'numeric'})
    : view==='week' ? calendarWeekLabel(days[0],days[6]) : dayLabel(selected,{day:'numeric',month:'long'});
  const agenda = [
    ...getEvents(selected).map(event => ({
      key:'event:'+event.id+':'+event.occurrence_at, title:event.title,
      time:event.all_day?t("Весь день"):parts(event.start_at,timezone).hour+':'+parts(event.start_at,timezone).minute,
      icon:'event', run:() => onEvent(event),
    })),
    ...getTasks(selected).map(({task,occurrence}) => {
      const stamp=occurrence.effective_start_at??occurrence.effective_due_at;
      const local=stamp?parts(stamp,timezone):null;
      return {key:'task:'+task.id+':'+occurrence.occurrence_at,title:task.title,
        time:task.all_day||!local?t("Весь день"):local.hour+':'+local.minute, icon:'task',run:() => onTask(task,occurrence)};
    }),
  ].sort((a,b) => a.time.localeCompare(b.time));
  const agendaItems = [...new Map(agenda.map(item => [item.key,item])).values()];
  const calendarColumns = {gridTemplateColumns: `74px repeat(${days.length}, minmax(0,1fr))`};
  return <section className="calendar-panel panel">
    <header className="calendar-toolbar">
      <div className="calendar-range">
        <button className="icon-button" aria-label={t("Предыдущий период")} onClick={() => changePeriod(-1)}><ChevronLeft size={19}/></button>
        <button className="icon-button" aria-label={t("Следующий период")} onClick={() => changePeriod(1)}><ChevronRight size={19}/></button>
        <h2>{title}</h2><button className="button secondary small" onClick={() => onSelect(today)}>{t("Сегодня")}</button>
      </div>
      <div className="segmented" role="group" aria-label={t("Вид календаря")}>
        {(['agenda','day','week','month'] as const).map((key,index) => <button key={key}
          className={view===key?'selected':''} aria-pressed={view===key} onClick={() => setView(key)}>
          {[t("Список"),t("День"),t("Неделя"),t("Месяц")][index]}
        </button>)}
      </div>
      <button className="button primary" onClick={()=>onCreate(selected)}><Plus size={16}/>{t("Событие")}</button>
    </header>
    {view==='agenda' ? <div className="hub-agenda">
      {agendaItems.map(item => <button key={item.key} className="hub-agenda-item" onClick={item.run}>
        <span>{item.time}</span><span><strong>{item.title}</strong><small>{item.icon==='task'?t("Задача"):t("Событие")}</small></span><ChevronRight size={17}/>
      </button>)}
      {!agendaItems.length && <p>{t("На этот день нет запланированных задач и событий.")}</p>}
      <button className="button secondary" onClick={() => onCreate(selected)}><Plus size={16}/>{t("Новое событие")}</button>
    </div> : view==='month' ? <div className="hub-month" aria-label={t("Месяц календаря")}>
      {[t("Пн"),t("Вт"),t("Ср"),t("Чт"),t("Пт"),t("Сб"),t("Вс")].map(label => <span className="hub-month-weekday" key={label}>{label}</span>)}
      {monthDays(selected).map(day => {
        const count=getEvents(day).length+getTasks(day).length;
        return <button key={day} type="button" aria-label={dayLabel(day)+t(", записей: ")+count}
          aria-current={day===today?'date':undefined} className={day.slice(0,7)===selected.slice(0,7)?'':'outside-month'}
          onClick={() => {onSelect(day);setView('agenda');}}>
          <strong>{Number(day.slice(-2))}</strong>{count>0 && <small>{count}</small>}
        </button>;
      })}
    </div> : <>
    <div className={`calendar-overflow ${view}`}><div className="calendar-inner"><div className="calendar-day-heads" style={calendarColumns}><span className="timezone-abbr" title={timezone}>{calendarOffsetLabel(selected, timezone)}</span>{days.map(day => <button className={`day-head ${day === today ? 'is-today' : ''}`} key={day} onClick={() => onSelect(day)} aria-label={t("Выбрать {0}", dayLabel(day))}><span>{dayLabel(day, { weekday: 'short' })}</span><strong>{Number(day.slice(-2))}</strong></button>)}</div>
      <div className="all-day-grid" style={calendarColumns}><span className="all-day-label">{t("Весь")}<br />{t("день")}</span>{days.map(day => <div className="all-day-cell" key={day}>{getEvents(day).filter(e => e.all_day).map(event => <button className="all-day-event" key={`${event.id}:${event.occurrence_at}`} onClick={() => onEvent(event)}>{event.title}</button>)}{getTasks(day).filter(({ task }) => task.all_day).map(({ task, occurrence }) => <button className={`all-day-task ${occurrence.status === 'completed' ? 'done' : ''}`} key={`${task.id}:${occurrence.occurrence_at}`} onClick={() => onTask(task, occurrence)}>{task.title}</button>)}</div>)}</div>
      <div className="calendar-scroll" ref={scroll}><div className="calendar-time-grid" style={calendarColumns}>
        <div className="hour-axis">{Array.from({ length: 24 }, (_, h) => <span key={h} style={{ top: h * 60 }}>{String(h).padStart(2, '0')}:00</span>)}</div>
        {days.map(day => <div className="calendar-day-column" key={day} onDragOver={event=>{if(dragged.current)event.preventDefault();}} onDrop={event=>drop(event,day)}>
          {Array.from({ length: 24 }, (_, h) => <button className="hour-slot" key={h} aria-label={t("Создать событие {0} в {1}:00", dayLabel(day), h)} style={{ top: h * 60 }} onClick={() => onCreate(day, `${String(h).padStart(2, '0')}:00`)}><Plus size={13} /></button>)}
          {layoutBlocks(calendarDayBlocks(day, timezone, calendar, tasks),22).map(block => {
            const duration=block.end-block.start;
            const compact=duration<45;
            const label=blockLabel(block);
            return <button key={block.id}
              draggable={!!onMove&&!!block.event&&!block.event.external_read_only&&!block.event.recurrence}
              onDragStart={event=>{if(block.event)beginDrag(event,block.event);}}
              onDragEnd={()=>{dragged.current=null;}}
              className={`calendar-block block-${block.color}${compact?' compact':''}${block.completed?' done':''}`}
              style={{top:block.start,height:Math.max(22,duration-3),
                left:`calc(${block.lane/block.lanes*100}% + 4px)`,width:`calc(${100/block.lanes}% - 8px)`}}
              onClick={()=>block.event?onEvent(block.event):onTask(block.task!,block.occurrence)}
              title={`${block.title} · ${dayLabel(day)} · ${label}`}
              aria-label={`${block.title}, ${dayLabel(day)}, ${label}`}>
              {compact&&<time>{blockTime(block.start)}</time>}
              <strong>{block.title}</strong>
              {!compact&&<time>{label}</time>}
              {block.event?.notes&&duration>70&&<p>{block.event.notes}</p>}
            </button>;
          })}
          {day===today&&<div className="current-time-line" style={{top:minutesOfDay(new Date().toISOString(),timezone)}}><i/></div>}
        </div>)}
      </div></div>
    </div></div><footer className="calendar-legend"><span><i className="green" />{t("События")}</span><span><i className="gold" />{t("Задачи")}</span><span className="calendar-hint"><CalendarDays size={13} />{t("Нажмите на свободное время, чтобы добавить событие")}</span></footer>
    </>}
  </section>;
}
