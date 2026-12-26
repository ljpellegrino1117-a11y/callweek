import test from 'node:test'
import assert from 'node:assert/strict'
import { setupSchema, actionSchema, monthRange } from '../server/input.ts'

const team = {
  name: 'Sample team', anchor: '2030-01-07', handoff: '07:00',zone: 'America/New_York',
  doctors: [{id:'one',name:'One',color:'blue'},{id:'two',name:'Two',color:'teal'}]
}

test('setup validates the rotation before the first account exists', () => {
  assert.deepEqual(setupSchema.parse({team}).review, [])
  for (const bad of [{anchor:'2030-01-06'},{handoff:'25:00'},{zone:'Central/Nowhere'},
    {doctors:[team.doctors[0], team.doctors[0]]}]) {
    assert.equal(setupSchema.safeParse({team:{...team,...bad}}).success,false)
  }
})

test('clients provide dates while the server assigns identity and timestamps', () => {
  const leg = {from:'one',to:'two',start:Date.UTC(2030,0,11),end:Date.UTC(2030,0,12)}
  const command = {type:'propose',proposal:{kind:'trade',legs:[leg],note:''}}
  assert(actionSchema.safeParse(command).success)
  for (const extra of [{actor:'two'},{now:Date.now()},{proposal:{...command.proposal,legs:[{...leg,start:leg.start+1}]}},
    {proposal:{...command.proposal,kind:'correction'}}]) assert(!actionSchema.safeParse({...command,...extra}).success)
})
test('month defaults to the team clock when UTC and local month differ', () => {
  const {start,end}=monthRange(team.zone,Date.UTC(2030,2,1,2))
  assert.equal(start,Date.UTC(2030,0,18,5))
  assert.equal(end,Date.UTC(2030,2,15,4))
})
