import {dateKey,dayDate,shiftDay} from '../lib/dates';
export type Habit = {id:string;title:string;kind:string;target:string|number;unit:string;weekdays:number[];created_at:string;archived:boolean;version:number;goal_id:string|null;contributes:boolean;reminder_time:string|null};
export type Checkin = {day:string;value:string|number};
export function habitSchedule(h:Habit,timezone:string){
  const created=dateKey(h.created_at,timezone);
  return (day:string,today:string)=>day<=today&&day>=created&&h.weekdays.includes((dayDate(day).getUTCDay()+6)%7);
}
export function dayStats(habits:Habit[],history:Record<string,Checkin[]>,day:string,today:string,timezone:string){
  const due=habits.filter(h=>!h.archived&&habitSchedule(h,timezone)(day,today));
  const done=due.filter(h=>Number(history[h.id]?.find(c=>c.day===day)?.value||0)>=Number(h.target)).length;
  return {due:due.length,done,percent:due.length?Math.round(100*done/due.length):null};
}
export function monthDays(month:string){
  const result:string[]=[];let day=month+'-01';while(day.startsWith(month)){result.push(day);day=shiftDay(day,1);}return result;
}
