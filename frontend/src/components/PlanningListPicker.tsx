import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {DragEvent, PointerEvent} from 'react';
import {createPortal} from 'react-dom';
import {ArrowDown, ArrowUp, GripVertical, ListChecks, LoaderCircle, MoreHorizontal, Pencil, Pin, PinOff, ShoppingBasket, Trash2} from 'lucide-react';
import {t} from '../lib/language';
import {api, errorMessage} from '../lib/api';
import {listDisplayName, listIsPinned} from '../lib/workspace';
import type {Notify, PlanningList} from '../lib/types';
import {ConfirmDialog, Modal} from './ui';
import './planning-list-picker.css';

type Placement = {pinned:boolean} | {target_id:string;before:boolean};
type Destination = Extract<Placement,{target_id:string}>;
type Menu = {id:string;x:number;y:number;trigger:HTMLElement|null};

export function PlanningListPicker({lists, selectedId, onSelect, refresh, notify, sidebar=false}: {
  lists:PlanningList[]; selectedId?:string; onSelect:(id:string)=>void;
  refresh:()=>Promise<void>; notify:Notify; sidebar?:boolean;
}) {
  const [menu,setMenu]=useState<Menu|null>(null);
  const [dialog,setDialog]=useState<{list:PlanningList;action:'rename'|'delete'}|null>(null);
  const [busy,setBusy]=useState(false);
  const [destination,setDestination]=useState<Destination|null>(null);
  const menuRef=useRef<HTMLDivElement>(null);
  const pickerRef=useRef<HTMLDivElement>(null);
  const dragged=useRef<string|null>(null);
  const writing=useRef(false);
  const activeMenuList=lists.find(list=>list.id===menu?.id);

  useLayoutEffect(()=>{
    const node=menuRef.current;
    if(!menu||!node)return;
    node.style.left=`${Math.max(8,Math.min(menu.x,window.innerWidth-node.offsetWidth-8))}px`;
    node.style.top=`${Math.max(8,Math.min(menu.y,window.innerHeight-node.offsetHeight-8))}px`;
    node.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({preventScroll:true});
  },[menu]);

  useEffect(()=>{
    if(!menu)return;
    const outside=(event:globalThis.PointerEvent)=>{
      if(event.target instanceof Node&&!menuRef.current?.contains(event.target)&&!menu.trigger?.contains(event.target))setMenu(null);
    };
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=='Escape')return;
      setMenu(null);
      menu.trigger?.focus({preventScroll:true});
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',escape);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('keydown',escape);
    };
  },[menu]);

  async function place(id:string, placement:Placement) {
    if(writing.current)return;
    writing.current=true;
    setBusy(true);
    menu?.trigger?.focus({preventScroll:true});
    setMenu(null);
    try {
      await api(`/planning/lists/${id}/placement`,{method:'PATCH',body:placement});
    }catch(error){notify(errorMessage(error),'error');}
    finally{
      await refresh();
      writing.current=false;
      setBusy(false);
    }
  }

  function destinationAt(row:HTMLElement|null, y:number):Destination|null {
    const target=lists.find(list=>list.id===row?.dataset.planningList);
    const source=lists.find(list=>list.id===dragged.current);
    if(!row||!pickerRef.current?.contains(row)||!source||!target||source.id===target.id
      ||listIsPinned(source)!==listIsPinned(target))return null;
    const bounds=row.getBoundingClientRect();
    return {target_id:target.id,before:y<bounds.top+bounds.height/2};
  }

  function finishDrag(target:Destination|null=null) {
    const id=dragged.current;
    dragged.current=null;
    setDestination(null);
    if(id&&target)void place(id,target);
  }

  function startDrag(event:DragEvent<HTMLDivElement>,id:string) {
    if(writing.current){event.preventDefault();return;}
    setMenu(null);
    dragged.current=id;
    event.dataTransfer.effectAllowed='move';
    event.dataTransfer.setData('text/plain',id);
  }

  function touchDestination(event:PointerEvent<HTMLSpanElement>) {
    const row=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-planning-list]')??null;
    return destinationAt(row,event.clientY);
  }

  const siblings=activeMenuList?lists.filter(list=>listIsPinned(list)===listIsPinned(activeMenuList)):[];
  const index=siblings.findIndex(list=>list.id===activeMenuList?.id);
  const beginEdit=(action:'rename'|'delete',list:PlanningList)=>{
    setMenu(null);
    menu?.trigger?.focus({preventScroll:true});
    setDialog({action,list});
  };

  return <>
    <div ref={pickerRef} className={`planning-list-picker${sidebar?' planning-list-picker-sidebar':''}`} aria-busy={busy}>
      {lists.map(list=>{
        const name=listDisplayName(list);
        const pinned=listIsPinned(list);
        const selected=list.id===selectedId;
        const dropClass=destination?.target_id===list.id?(destination.before?' drop-before':' drop-after'):'';
        return <div key={list.id} data-planning-list={list.id} className={`planning-list-choice${selected?' selected':''}${dropClass}`}
          draggable={!busy}
          onDragStart={event=>startDrag(event,list.id)}
          onDragEnd={()=>finishDrag()}
          onDragOver={event=>{
            const target=destinationAt(event.currentTarget,event.clientY);
            setDestination(target);
            if(target){event.preventDefault();event.dataTransfer.dropEffect='move';}
          }}
          onDragLeave={event=>{
            if(!(event.relatedTarget instanceof Node)||!event.currentTarget.contains(event.relatedTarget))setDestination(null);
          }}
          onDrop={event=>{event.preventDefault();finishDrag(destinationAt(event.currentTarget,event.clientY));}}
          onContextMenu={event=>{
            event.preventDefault();
            setMenu({id:list.id,x:event.clientX,y:event.clientY,trigger:event.currentTarget.querySelector('button')});
          }}>
          <span className="planning-list-grip" aria-hidden="true"
            onPointerDown={event=>{
              if(event.pointerType==='mouse'||!event.isPrimary||busy)return;
              event.currentTarget.setPointerCapture(event.pointerId);
              dragged.current=list.id;
              setMenu(null);
            }}
            onPointerMove={event=>{if(event.currentTarget.hasPointerCapture(event.pointerId))setDestination(touchDestination(event));}}
            onPointerUp={event=>{if(event.currentTarget.hasPointerCapture(event.pointerId))finishDrag(touchDestination(event));}}
            onPointerCancel={()=>finishDrag()}>
            <GripVertical size={17}/>
          </span>
          <button type="button" className="planning-list-open" aria-current={selected?'true':undefined} onClick={()=>onSelect(list.id)}>
            {!sidebar&&(list.kind==='shopping'?<ShoppingBasket size={19}/>:<ListChecks size={19}/>)}
            <span>{name}</span>
            {pinned&&<Pin className="planning-list-pin" size={14} aria-hidden="true"/>}
            <small>{sidebar?list.item_count:`${list.completed_count} / ${list.item_count}`}</small>
          </button>
          <button type="button" className="icon-button planning-list-menu-trigger" aria-label={t('Действия списка: {0}',name)}
            aria-expanded={menu?.id===list.id} onClick={event=>{
              const rect=event.currentTarget.getBoundingClientRect();
              setMenu(menu?.id===list.id?null:{id:list.id,x:rect.left,y:rect.bottom+4,trigger:event.currentTarget});
            }}><MoreHorizontal size={18}/></button>
        </div>;
      })}
    </div>
    {menu&&activeMenuList&&createPortal(
      <div className="action-menu planning-list-menu" ref={menuRef} role="group" aria-label={t('Действия списка: {0}',listDisplayName(activeMenuList))}>
        <button type="button" disabled={busy} onClick={()=>void place(activeMenuList.id,{pinned:!listIsPinned(activeMenuList)})}>
          {listIsPinned(activeMenuList)?<PinOff size={16}/>:<Pin size={16}/>}
          {listIsPinned(activeMenuList)?t('Открепить список'):t('Закрепить список')}
        </button>
        <button type="button" disabled={busy||index<=0} onClick={()=>void place(activeMenuList.id,{target_id:siblings[index-1].id,before:true})}>
          <ArrowUp size={16}/>{t('Переместить выше')}
        </button>
        <button type="button" disabled={busy||index<0||index>=siblings.length-1} onClick={()=>void place(activeMenuList.id,{target_id:siblings[index+1].id,before:false})}>
          <ArrowDown size={16}/>{t('Переместить ниже')}
        </button>
        <button type="button" disabled={!activeMenuList.is_editable||activeMenuList.is_system} onClick={()=>beginEdit('rename',activeMenuList)}>
          <Pencil size={16}/>{t('Переименовать')}
        </button>
        <button type="button" className="danger-text" disabled={!activeMenuList.is_editable||activeMenuList.is_system} onClick={()=>beginEdit('delete',activeMenuList)}>
          <Trash2 size={16}/>{t('Удалить список')}
        </button>
      </div>,document.body)}
    {dialog?.action==='rename'&&<ListNameDialog title={t('Переименовать список')} value={dialog.list.name}
      onClose={()=>setDialog(null)} onSave={async name=>{
        await api(`/planning/lists/${dialog.list.id}`,{method:'PATCH',body:{name,version:dialog.list.version}});
        await refresh();
        notify(t('Название обновлено'));
      }}/>}
    {dialog?.action==='delete'&&<ConfirmDialog title={t('Удалить список?')}
      description={t('«{0}» {1}. Это действие нельзя отменить.',dialog.list.name,t('и все его пункты будут удалены'))}
      onClose={()=>setDialog(null)} onConfirm={async ()=>{
        await api(`/planning/lists/${dialog.list.id}`,{method:'DELETE'});
        await refresh();
        notify(t('Удалено'));
      }}/>}
  </>;
}

export function ListNameDialog({title,value,onClose,onSave}:{
  title:string;value:string;onClose:()=>void;onSave:(name:string)=>Promise<void>;
}) {
  const [name,setName]=useState(value);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  return <Modal title={title} onClose={()=>{if(!busy)onClose();}} className="compact-modal entry-form entry-shopping">
    <form onSubmit={async event=>{
      event.preventDefault();
      if(busy||!name.trim())return;
      setBusy(true);
      setError('');
      try{await onSave(name.trim());onClose();}
      catch(cause){setError(errorMessage(cause));}
      finally{setBusy(false);}
    }}>
      <div className="modal-body">
        <label className="field">{t('Название')}
          <input className="input" autoFocus required maxLength={100} value={name}
            onChange={event=>setName(event.target.value)} placeholder={t('Например, идеи для выходных')}/>
        </label>
        {error&&<p className="field-error" role="alert">{error}</p>}
      </div>
      <footer className="modal-footer">
        <button className="button secondary" type="button" disabled={busy} onClick={onClose}>{t('Отмена')}</button>
        <button className="button primary" disabled={busy||!name.trim()}>
          {busy&&<LoaderCircle size={15} className="spinner"/>}{t('Сохранить')}
        </button>
      </footer>
    </form>
  </Modal>;
}
