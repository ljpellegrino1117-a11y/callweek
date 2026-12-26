import assert from 'node:assert/strict'
import test from 'node:test'
import type { Leg, Request, Team } from '../shared/types.ts'
import { participants, planned } from '../client/model.ts'
import { agreement, existingCoverage, inputLeg, parseInputs, projected, repayment, returnLeg } from '../client/trades.ts'
import { duration, fromLocal, local } from '../client/time.ts'

const team: Team = {
  name:'Bayside', zone:'America/New_York', anchor:'2031-01-06', handoff:'07:00',
  doctors:[{id:'a',name:'Ari',color:'blue'},{id:'b',name:'Blair',color:'violet'}],
}
const ms = (s: string)=>fromLocal(s,team)
const first: Leg = {from:'a',to:'b',start:ms('2031-01-11T07:00'),end:ms('2031-01-13T07:00')}
const second: Leg = {from:'b',to:'a',start:ms('2031-01-17T19:00'),end:ms('2031-01-20T07:00')}
const original: Request = {
  id:'original', kind:'trade', legs:[first], note:'', status:'approved',
  author:'a', affected:['a','b'], createdAt:0, votes:[],
}
const linked: Request = {...original,id:'return',legs:[second],returnFor:'original'}

test('a 60h return on 48h opens 12h in reverse, payable under the same agreement',()=>{
  const requests = [original,linked]
  const {remaining,legs} = agreement(requests,original)
  assert.deepEqual(remaining,[{debtor:'b',creditor:'a',minutes:720}])
  const next = repayment(team,legs,remaining[0],second.end)!
  assert.equal(next.from,'a')
  assert.equal(next.to,'b')
  assert.equal(duration(next),'12h')
  assert.equal(local(next.start,team),'2031-01-24T19:00')
  assert.deepEqual(parseInputs(team,[inputLeg(team,next)]),[next])
  const proposal: Request = {...original,returnFor:original.id,id:'repay',legs:[next],status:'pending'}
  assert.deepEqual(planned(projected(requests,proposal)),[])
  assert.deepEqual(agreement([...requests,proposal],original).remaining,remaining)
  assert.deepEqual(agreement([...requests,{...proposal,status:'approved'}],original).remaining,[])
})

test('corrections preserve returns linked against older versions and exclude superseded hours',()=>{
  const corrected: Request = {...original,id:'v2',targetId:original.id,kind:'correction',legs:[{...first,start:first.start-12*3600000}]}
  const requests = [original,linked]
  assert.deepEqual(planned(projected(requests,corrected)),[])
  const accepted: Request[] = [{...original,status:'superseded',replacedBy:corrected.id},linked,corrected]
  assert.deepEqual(agreement(accepted,corrected).remaining,[])
  assert.deepEqual(agreement(accepted.map(r=>r===linked?{...r,status:'superseded'}:r),corrected).remaining,
    [{debtor:'a',creditor:'b',minutes:3600}])
  const shorter = {...linked,id:'new-return',targetId:linked.id,legs:[{...second,start:second.start+30*60000}]}
  assert.deepEqual(planned(projected(accepted,shorter)),[{debtor:'a',creditor:'b',minutes:30}])
})

test('continuous coverage preserves the earlier day and blocks charging that day twice',()=>{
  const sunday = {...first,start:ms('2031-01-12T07:00')}
  const prior = {...original,legs:[sunday]}
  const extension = {...original,legs:[{...first,start:ms('2031-01-08T07:00'),end:sunday.start}]}
  assert.deepEqual(existingCoverage([prior],extension),{adjacent:[sunday],overlaps:[]})
  assert.equal(duration(extension.legs[0]),'96h')
  assert.equal(duration(sunday),'24h')
  assert.deepEqual(existingCoverage([prior],original),{adjacent:[],overlaps:[sunday]})
  assert.deepEqual(existingCoverage([prior],{...original,kind:'correction',targetId:prior.id}),{adjacent:[],overlaps:[]})
})

test('requests check overlaps, ownership and Monday handoffs before review',()=>{
  const row = inputLeg(team,first)
  assert.throws(()=>parseInputs(team,[row,row]),/overlap/)
  assert.throws(()=>parseInputs(team,[{...row,end:'2031-01-13T07:01'}]),/handoff/)
  assert.throws(()=>parseInputs(team,[{...row,from:'b',to:'a'}]),/originally scheduled/)
  assert.deepEqual(parseInputs(team,[row,inputLeg(team,second)]),[first,second])
})

test('a second correction and cancellation use the reassigned doctors, not historical voters',()=>{
  const reassigned: Request = {...original,id:'v2',kind:'correction',targetId:original.id,
    legs:[{...first,to:'c'}],affected:['a','b','c']}
  assert.deepEqual([...participants(original.legs,reassigned.legs)],['a','b','c'])
  assert.equal(participants(reassigned.legs).has('b'),false)
  assert.deepEqual([...participants(reassigned.legs,[])],['a','c'])
  const later = {...reassigned.legs[0],start:first.start+3600000}
  assert.deepEqual([...participants(reassigned.legs,[later])],['a','c'])
  assert.deepEqual([...participants(reassigned.legs,[first])],['a','c','b'])
})

test('spring-forward weekend caps the suggestion at handoff and leaves one hour owing',()=>{
  const out = {...second,start:ms('2031-02-28T19:00'),end:ms('2031-03-03T07:00')}
  const next = returnLeg(team,out,out.end)!
  assert.equal(local(next.start,team),'2031-03-07T19:00')
  assert.equal(local(next.end,team),'2031-03-10T07:00')
  assert.equal(duration(next),'59h')
  assert.deepEqual(parseInputs(team,[inputLeg(team,next)]),[next])
  assert.deepEqual(planned([out,next]),[{debtor:'b',creditor:'a',minutes:60}])
})

test('fall-back weekend returns only the actual minutes owed and stays within the week',()=>{
  const out = {...second,start:ms('2031-10-24T19:00'),end:ms('2031-10-27T07:00')}
  const next = returnLeg(team,out,out.end)!
  assert.equal(local(next.start,team),'2031-10-31T19:00')
  assert.equal(local(next.end,team),'2031-11-03T06:00')
  assert.equal(duration(next),'60h')
  assert.deepEqual(parseInputs(team,[inputLeg(team,next)]),[next])
  assert.deepEqual(planned([out,next]),[])
})

test('an aggregate return cannot run into the next week, and another return can settle the rest',()=>{
  const legs = [first,{...first,start:ms('2031-01-08T07:00'),end:ms('2031-01-09T07:00')}]
  const next = repayment(team,legs,planned(legs)[0],first.end)!
  assert.equal(duration(next),'48h')
  assert.equal(local(next.end,team),'2031-01-20T07:00')
  legs.push(next)
  assert.deepEqual(planned(legs),[{debtor:'a',creditor:'b',minutes:1440}])
  const rest = repayment(team,legs,planned(legs)[0],first.end)!
  assert.ok(rest.start>=next.end)
  assert.deepEqual(planned([...legs,rest]),[])
  assert.deepEqual(parseInputs(team,[inputLeg(team,next),inputLeg(team,rest)]),[next,rest])
})
