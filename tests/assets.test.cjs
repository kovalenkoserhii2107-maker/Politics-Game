const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {stamp}=require('../tools/stamp_assets.js');
// Без свежих меток браузер может смешать новые стили со старыми скриптами.
test('index.html references css/js with current content hashes',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 assert.equal(stamp(html),html,'Метки версий устарели: node tools/stamp_assets.js');
 const refs=html.match(/(?:src|href)="(?:css|js)\/[^"]+"/g)||[];
 assert.ok(refs.length>=10);
 for(const ref of refs)assert.match(ref,/\?v=[0-9a-f]{10}"$/);
});
// Новый модуль легко забыть подключить: в тестах он грузится, а в браузере — нет.
test('every engine script in js/ is included by index.html',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 for(const file of fs.readdirSync(path.join(__dirname,'../js')).filter(f=>f.endsWith('.js')))
  assert.ok(html.includes(`src="js/${file}?v=`),`index.html не подключает js/${file}`);
});
// Подробная карта: каждой области — свой файл, а метка в указателе — от его содержимого.
test('every region has a detail file and the index hashes are current',()=>{
 const vm=require('node:vm'),crypto=require('node:crypto'),dir=path.join(__dirname,'../js/data');
 const read=(file,name)=>vm.runInNewContext(fs.readFileSync(path.join(dir,file),'utf8')+`;${name}`);
 const index=read('DetailIndex.js','DetailIndex'),regions=read('RegionsDB.js','RegionsDB'),found=new Set();
 const files=fs.readdirSync(path.join(dir,'detail')).map(f=>f.replace(/\.js$/,''));
 assert.deepEqual(files.sort(),Object.keys(index).sort());
 for(const file of files){
  const text=fs.readFileSync(path.join(dir,'detail',file+'.js'),'utf8');
  assert.equal(crypto.createHash('sha1').update(text).digest('hex').slice(0,8),index[file][0],`${file}: node tools/build_details.js`);
  vm.runInNewContext(text,{MapDetail:{add:(name,list)=>{
   for(const [id,info] of Object.entries(list)){
    assert.ok(regions[id],`${id}: нет на карте`);assert.match(info.p,/^M/);found.add(id);
    // указатель должен привести к этому же файлу
    const [cc,n]=id.split('-');assert.equal(file.split('.')[0],cc);
    if(index[file].length>1)assert.ok(index[file].slice(1).includes(+n),`${id}: не записан в ${file}`);
   }
  }}});
 }
 const missing=Object.keys(regions).filter(id=>!found.has(id));
 assert.deepEqual(missing,['VA-1']);     // Ватикана нет в подробном слое Natural Earth
});
