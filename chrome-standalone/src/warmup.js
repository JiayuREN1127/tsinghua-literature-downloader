// Session-only. Never infer a subscription or reuse a previous run's login.
export const labels={
 ebsco:'EBSCO',sage:'SAGE',oxford:'Oxford Academic',wiley:'Wiley',
 nature:'Nature',pnas:'PNAS',sciencedirect:'ScienceDirect',proquest:'ProQuest',
 springer:'SpringerLink',tandfonline:'Taylor & Francis',jstor:'JSTOR'
}
export class Warmup {
 groups=new Map()
 routes=new Map()
 resumed=new Set()
 // Every row reaches this point before leaving Alma. Reserve the first
 // attempt synchronously so two simultaneous matches cannot open two logins.
 admit(row,db,discovering=false){
  const previous=this.routes.get(row)
  if(previous!==db){
   const old=this.groups.get(previous)
   if(old){
    old.rows.delete(row)
    if(!old.rows.size)this.groups.delete(previous)
    else if(old.sample===row){old.sample=null;old.phase='retry'}
   }
   this.routes.set(row,db)
  }
  let group=this.groups.get(db)
  if(!group){
   group={db,rows:new Set(),phase:'retry',sample:null}
   this.groups.set(db,group)
  }
  group.rows.add(row)
  if(group.phase==='ready')return !discovering||previous===db
  if(group.phase==='retry'||group.sample===row){
   group.sample=row
   group.phase='testing'
   return true
  }
  return false
 }
 complete(row){
  const group=this.groups.get(this.routes.get(row))
  if(group?.sample!==row||group.phase!=='testing')return
  group.phase=row.state==='verified'?'ready':row.state==='verify'?'login':'retry'
 }
 // Unknown holdings and replacement probes precede ordinary transfers.
 rank(row){
  const group=this.groups.get(this.routes.get(row))
  if(!group)return 1
  if(group.phase==='retry')return group.sample===row?0:1
  if(group.phase==='ready')return 2
  return group.sample===row?0:Infinity
 }
 waiting(){
  return [...this.groups.values()].filter(g=>g.phase==='login')
 }
}
