// A foreground operation owns the single progress display; background jobs keep their own state.
export class ActivityState {
  constructor(){this.tasks=new Map();this.sequence=0;this.notice={label:'Ready',error:false};}
  update(key,label,value,total,priority=50){
    const bounded=Number.isFinite(total)&&total>0;
    this.tasks.set(key,{key,label,priority,sequence:++this.sequence,value:bounded&&Number.isFinite(value)?Math.max(0,Math.min(value,total)):null,total:bounded?total:null});
  }
  finish(key){this.tasks.delete(key);}
  announce(label,{error=false}={}){if(label?.trim())this.notice={label,error};}
  get current(){
    const task=[...this.tasks.values()].sort((a,b)=>b.priority-a.priority||b.sequence-a.sequence)[0];
    return task?{...task,working:true,error:false}:{...this.notice,working:false,value:null,total:null};
  }
}
