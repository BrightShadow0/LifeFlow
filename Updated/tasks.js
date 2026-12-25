(function(global){
'use strict';
let viewRenderers={};
function configureRenderers(renderers){viewRenderers={...(renderers||{})};}
function render(state,view){const renderer=viewRenderers[view];return typeof renderer==='function'?renderer(state||{}):'';}
function updateTaskCompletion(id,done,root){
  const scope=root||document,escaped=global.CSS?.escape?global.CSS.escape(String(id)):String(id).replace(/["\\]/g,'\\$&');
  const rows=scope.querySelectorAll('[data-task-id="'+escaped+'"]');let updated=0;
  rows.forEach(node=>{const row=node.matches('.task,.kcard')?node:node.closest('.task,.kcard');if(row){row.classList.toggle('done',!!done);const checkbox=row.querySelector('input[data-lf-change="task-done"]');if(checkbox)checkbox.checked=!!done;updated++;}});
  return updated;
}
function createTaskController(options){
  const {stateManager,getCurrentState,uid}=options||{};
  if(!stateManager||typeof stateManager.setState!=='function')throw new TypeError('Task controller requires a StateManager.');
  const getTasks=()=>stateManager.getState().tasks||[];
  function commit(tasks){
    const current=getCurrentState()||stateManager.getState();
    stateManager.setState({...current,tasks});
    stateManager.flush();
    return tasks;
  }
  function nextOrder(tasks,status){
    return tasks.filter(task=>task.status===(status||'todo')).length;
  }
  function add(task){
    const tasks=getTasks();
    const next=Object.assign({id:uid(),title:'',tags:[],priority:'medium',due:null,startTime:null,endTime:null,recur:'none',status:'todo',done:false,subtasks:[]},task||{});
    if(!Number.isFinite(Number(next.order))) next.order=nextOrder(tasks,next.status);
    commit([...tasks,next]);
    return next;
  }
  function addMany(items){
    if(!Array.isArray(items)||!items.length)return [];
    const next=getTasks().slice();
    const placed=items.map(item=>{
      const copy={...item};
      if(!Number.isFinite(Number(copy.order))) copy.order=nextOrder(next,copy.status);
      next.push(copy);
      return copy;
    });
    commit(next);
    return placed;
  }
  function toggleDone(id){
    const tasks=getTasks();
    const index=tasks.findIndex(task=>String(task.id)===String(id));
    if(index<0)return false;
    const next=tasks.map(task=>({...task,subtasks:Array.isArray(task.subtasks)?task.subtasks.map(sub=>({...sub})):[]}));
    const task=next[index];
    task.done=!task.done;
    let recurringTask=null;
    if(task.done&&task.recur!=='none'&&task.due){
      const date=new Date(task.due);
      if(task.recur==='daily')date.setDate(date.getDate()+1);
      if(task.recur==='weekly')date.setDate(date.getDate()+7);
      if(task.recur==='monthly')date.setMonth(date.getMonth()+1);
      recurringTask={title:task.title,tags:task.tags,priority:task.priority,due:date.toISOString(),startTime:task.startTime||null,endTime:task.endTime||null,recur:task.recur,status:'todo'};
      recurringTask=Object.assign({id:uid(),title:'',tags:[],priority:'medium',due:null,startTime:null,endTime:null,recur:'none',status:'todo',done:false,subtasks:[]},recurringTask);
    }
    if(recurringTask){recurringTask.order=nextOrder(next,recurringTask.status);next.push(recurringTask);}
    commit(next);
    return true;
  }
  function remove(id){
    const tasks=getTasks();
    const index=tasks.findIndex(task=>String(task.id)===String(id));
    if(index<0)return null;
    const task=tasks[index];
    commit(tasks.filter((_,i)=>i!==index));
    return {task,index};
  }
  function restore(record){
    if(!record||!record.task)return false;
    const tasks=getTasks();
    if(tasks.some(task=>String(task.id)===String(record.task.id)))return false;
    const next=tasks.slice();
    next.splice(Math.min(Math.max(0,record.index||0),next.length),0,record.task);
    commit(next);
    return true;
  }
  function addSubtask(id,text){
    if(!text)return false;
    const tasks=getTasks(),index=tasks.findIndex(task=>String(task.id)===String(id));
    if(index<0)return false;
    const next=tasks.map(task=>({...task,subtasks:Array.isArray(task.subtasks)?task.subtasks.map(sub=>({...sub})):[]}));
    next[index].subtasks.push({id:uid(),text,done:false});
    commit(next);return true;
  }
  function toggleSubtask(taskId,subtaskId){
    const tasks=getTasks(),index=tasks.findIndex(task=>String(task.id)===String(taskId));
    if(index<0)return false;
    const next=tasks.map(task=>({...task,subtasks:Array.isArray(task.subtasks)?task.subtasks.map(sub=>({...sub})):[]}));
    const sub=next[index].subtasks.find(item=>String(item.id)===String(subtaskId));
    if(!sub)return false;
    sub.done=!sub.done;commit(next);return true;
  }
  function completeAll(){
    const tasks=getTasks(),remaining=tasks.filter(task=>!task.done);
    if(!remaining.length)return 0;
    commit(tasks.map(task=>task.done?task:{...task,done:true,status:'done'}));
    return remaining.length;
  }
  function clearCompleted(){
    const tasks=getTasks(),completed=tasks.filter(task=>task.done);
    if(!completed.length)return 0;
    commit(tasks.filter(task=>!task.done));
    return completed.length;
  }
  function update(id,patch){
    const tasks=getTasks(),index=tasks.findIndex(task=>String(task.id)===String(id));
    if(index<0)return false;
    const next=tasks.map(task=>({...task}));
    next[index]={...next[index],...patch};
    commit(next);return true;
  }
  function updateAll(updater){
    if(typeof updater!=='function')throw new TypeError('updateAll expects a function.');
    const next=updater(getTasks());
    if(!Array.isArray(next))throw new TypeError('Task update must return an array.');
    commit(next);return next;
  }
  // Move a task to a position inside a column. Index is the slot the card is
  // dropped into, counted over the cards already in that column.
  function move(id,status,index){
    const tasks=getTasks();
    const from=tasks.findIndex(task=>String(task.id)===String(id));
    if(from<0)return false;
    const columns={todo:[],doing:[],done:[]};
    const target=columns.hasOwnProperty(status)?status:(columns.hasOwnProperty(tasks[from].status)?tasks[from].status:'todo');
    const moving={...tasks[from],status:target,done:target==='done'};
    tasks.forEach((task,i)=>{
      if(i===from)return;
      const key=columns.hasOwnProperty(task.status)?task.status:'todo';
      columns[key].push(task);
    });
    const list=columns[target];
    const raw=Number(index);
    const at=Number.isFinite(raw)?Math.max(0,Math.min(Math.trunc(raw),list.length)):list.length;
    list.splice(at,0,moving);
    const ordered=[];
    ['todo','doing','done'].forEach(key=>{
      columns[key].forEach((task,position)=>ordered.push({...task,order:position}));
    });
    commit(ordered);
    return true;
  }
  return {getTasks,add,addMany,toggleDone,remove,restore,addSubtask,toggleSubtask,completeAll,clearCompleted,update,updateAll,move};
}
global.LifeFlowTasksModule={createTaskController,configureRenderers,render,updateTaskCompletion};
})(window);
