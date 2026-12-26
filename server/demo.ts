import { Temporal } from '@js-temporal/polyfill'
import { randomUUID } from 'node:crypto'
import { createDatabase } from './store.ts'
import type { Leg, Team } from '../shared/types.ts'

export function demo(now: number) {
  const zone='America/New_York'
  const day=Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone).toPlainDate()
  const monday=day.subtract({days:day.dayOfWeek-1})
  const team:Team={
    name:'Harbor Anesthesia', zone, handoff:'07:00', anchor:monday.toString(),
    doctors:[
      {id:'maya',name:'Maya Chen',color:'blue'},
      {id:'noah',name:'Noah Ellis',color:'violet'},
      {id:'nia',name:'Nia Brooks',color:'teal'}
    ]
  }
  const store=createDatabase(':memory:',{team,review:[]},now)
  const at=(days:number,time='07:00')=>monday.add({days}).toZonedDateTime({timeZone:zone,plainTime:time}).epochMilliseconds
  const propose=(actor:string, legs:Leg[],note:string,time:number)=>{
    store.command(actor,randomUUID(),{type:'propose',proposal:{kind:'trade',legs,note}},time)
    const request=store.current(time).ledger.requests.at(-1)
    if(!request) throw new Error('Unable to create sample request.')
    return request.id
  }
  const trade=propose('nia',[
    {from:'nia',to:'noah',start:at(-4),end:at(-2)},
    {from:'noah',to:'nia',start:at(9),end:at(11)}
  ],'Two days each. Please confirm both dates.',at(-18,'12:30'))
  store.command('noah',randomUUID(),{type:'approve',id:trade},at(-18,'14:15'))
  store.current(at(-2))
  propose('noah',[
    {from:'noah',to:'maya',start:at(11,'19:00'),end:at(14)},
    {from:'maya',to:'noah',start:at(25,'19:00'),end:at(28)}
  ],'Could we trade these two weekends?',at(-1,'15:10'))
  return store
}
