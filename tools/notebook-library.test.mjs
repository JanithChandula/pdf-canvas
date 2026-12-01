import { test } from 'node:test';
import assert from 'node:assert/strict';
import { libraryItems } from '../viewer/notebook-manager.js';

test('library search finds notebook names ignoring accents and case, newest first',()=>{
 const records=[{id:'1',title:'Résumé notes',updatedAt:10},{id:'2',title:'Java course',updatedAt:30},{id:'3',title:'Resume examples',updatedAt:20}];
 assert.deepEqual(libraryItems(records).map(i=>i.id),['2','3','1']);
 assert.deepEqual(libraryItems(records,' RESUME ').map(i=>i.id),['3','1']);
 assert.deepEqual(libraryItems(records,'missing'),[]);
 assert.deepEqual(records.map(i=>i.id),['1','2','3']);
});
test('older notebooks without dates remain listed and ties sort by title',()=>{
 const records=[{id:'1',title:'Zoology'},{id:'2',title:'Algebra'}];
 assert.deepEqual(libraryItems(records).map(i=>i.id),['2','1']);
});
