import test from 'node:test'
import assert from 'node:assert/strict'
import { catalogueView, groupAppointments } from '../src/board.js'
import { pageFor } from '../src/workspaceData.js'

test('existing workspace links still resolve and owner home opens insights', () => {
  const pages = {
    setup: 'dashboard', 'knowledge-base': 'knowledge', 'knowledge-gaps': 'knowledgeGaps',
    catalogue: 'catalogue', 'embed-widget': 'widget', preview: 'preview',
    leads: 'leads', 'appointment-requests': 'appointments', top: 'insights', '': 'insights',
  }
  for (const [hash, expected] of Object.entries(pages)) assert.equal(pageFor(hash), expected)
})

test('upcoming requests sort by instant and history retains completed and past requests', () => {
  const now = Date.parse('2030-01-01T00:00Z')
  const rows = [
    ['Pending', '2030-01-01T05:00Z'],
    ['Pending', '2030-01-01T07:00+05:30'],
    ['Pending', '2030-01-01T00:00Z'],
    ['Confirmed', '2030-01-01T08:00Z'],
    ['Confirmed', '2029-12-31T20:00Z'],
    ['Declined', '2030-01-02T11:00Z'],
    ['Cancelled', '2030-01-01T23:00Z'],
  ].map(([status,preferredAt],id) => Object.freeze({id,status,preferredAt}))
  const result = groupAppointments(Object.freeze(rows),now)
  assert.deepEqual(result.Pending.map(r => r.id), [1,0])
  assert.deepEqual(result.Confirmed.map(r => r.id), [3])
  assert.deepEqual(result.history.map(r => r.id), [5,6,2,4])
})

test('catalogue filters and INR price sorting preserve visibility and input order', () => {
  const items = Object.freeze([
    {type:'service',name:'Lesson',description:'Group',pricePaise:50000,published:true,customerVisible:true},
    {type:'service',name:'Trial',description:'Group',pricePaise:20000,published:true},
    {type:'product',name:'Workbook',description:'Art',pricePaise:4000},
  ].map(Object.freeze))
  assert.deepEqual(catalogueView(items,'service','',' GROUP ','1'),[items[1],items[0]])
  for (const [i,v] of ['customers','agent','draft'].entries()) {
    assert.deepEqual(catalogueView(items,'',v,'',''),[items[i]])
  }
})
