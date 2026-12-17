import {create} from './assignment.ts';
import {work} from './engine.ts';
import {load} from './store.ts';
import {watch} from './watch.ts';

const [command,arg,...words]=process.argv.slice(2);
async function main(){
  if(command==='watch' && arg) return watch(arg);
  if(command==='show' && arg) return console.log(JSON.stringify(load(arg),null,2));
  if(command!=='resume' && command!=='run')throw new Error('Unknown command');
  const s=command==='resume'?load(arg):create({mode:arg,question:words.join(' ')});
  console.log('Shift',s.id);
  const result=await work(s.id);
  console.log(result.state,result.decision,result.review??result.failure??'');
  if(result.state==='failed')process.exitCode=1;
}
main().catch(()=>{
  console.error('Check the shift state, contract folder and arguments. See README for usage.');
  process.exitCode=1;
});
