import test from 'node:test';
import assert from 'node:assert/strict';
import parser from '../高保真原型/collect-data.js';

const gingerMilk = `姜汁撞热牛奶一共分三步： 榨姜汁、煮牛奶、冲撞凝固 。
【一、榨姜汁】
1. 选 云南小黄姜 （老姜效果不好），洗净去皮
2. 用搅拌机搅碎，包进纱布里用力挤干，过滤出的液体就是姜汁
3. 姜汁静置几分钟，底部会沉淀一层白色淀粉，搅拌均匀后再用
4. 多余的姜汁可以倒入冰格冷冻保存，下次解冻直接冲牛奶就行
【二、煮牛奶】
1. 倒纯牛奶入锅（博主用的是新疆牛奶，蛋白质含量高，凝固效果更好）
2. 加 半勺糖 ，煮到锅边冒小泡即可关火
3. 关火后等几十秒，让牛奶温度稍降
【三、冲撞凝固】
1. 碗底倒约 两勺姜汁 ，先搅拌一下（让底部淀粉混匀）
2. 将热牛奶从高处直接冲入碗中，不用盖盖子
3. 静置3～5分钟 ，就能看到表面凝固出一层白膜，勺子放上去也不会沉
评论区不少人反馈一次就成功了，关键点是：姜汁一定要新鲜榨的、牛奶要够热、冲的时候从高处倒下去。也有人说姜味偏辣、糖别放太多，按自己口味调整就好。`;

test('分阶段的姜汁撞热牛奶只生成一份可保存草稿', () => {
  const {entries} = parser.parse(gingerMilk);
  assert.deepEqual(entries.map(e=>e.name), ['姜汁撞热牛奶']);
  const [dish] = entries;
  assert.deepEqual(dish.items,[['云南小黄姜','用量未写'],['纯牛奶','用量未写'],['糖','半勺'],['姜汁','约两勺']]);
  for (const section of ['【一、榨姜汁】','【二、煮牛奶】','【三、冲撞凝固】']) assert.ok(dish.raw.includes(section));
  assert.ok(dish.prep.some(s=>s.includes('静置3～5分钟')));
  assert.ok(dish.prep.some(s=>s.includes('锅边冒小泡')));
  assert.ok(dish.tips.some(s=>s.includes('姜味偏辣')));
  assert.ok(!dish.prep.some(s=>s.includes('姜味偏辣')));
});

test('菜名、食材和做法下的编号都属于同一道菜', () => {
  for(const title of ['菜名：花卷','【花卷】','花卷','## 花卷']) {
    const {entries}=parser.parse(title+'\n【食材】\n1. 面粉300g\n2. 牛奶150ml\n【做法】\n1. 混合\n2. 揉面');
    assert.deepEqual(entries.map(e=>e.name),['花卷']);
    assert.deepEqual(entries[0].items,[['面粉','300 克'],['牛奶','150 毫升']]);
    assert.ok(entries[0].raw.includes('2. 揉面'));
  }
});

test('多道菜可以各自带编号步骤，部分收录仍按菜名选择', () => {
  const {entries,wanted}=parser.parse('1. 花卷\n食材：面粉\n步骤：\n1. 揉面\n2. 蒸熟\n2. 米糊\n食材：大米\n步骤：\n1. 洗米\n2. 打糊\n只收米糊');
  assert.deepEqual(entries.map(e=>e.name),['花卷','米糊']);
  assert.ok(entries[0].raw.includes('2. 蒸熟'));
  assert.ok(!entries[0].raw.includes('洗米'));
  assert.deepEqual(wanted,['米糊']);
  assert.deepEqual(parser.parse(parser.sampleText).entries.map(e=>e.name),['烤牛奶','紫薯米糊','黄瓜厚蛋烧','油泼面']);
});

test('只有步骤而没有菜名时留给确认页补名', () => {
  for(const input of ['1. 洗净\n2. 切块','【一、调糊】\n1. 搅拌\n【二、煎熟】\n1. 下锅','做法：\n1. 榨汁\n2. 过滤']) {
    assert.deepEqual(parser.parse(input).entries,[]);
  }
});

test('明确标注菜名的两份方子即使缺食材表也能分开', () => {
  const {entries}=parser.parse('菜名：苹果泥\n1. 蒸熟苹果\n菜名：南瓜泥\n1. 蒸熟南瓜');
  assert.deepEqual(entries.map(e=>e.name),['苹果泥','南瓜泥']);
});

test('行内食材后直接跟编号做法时，备料不混入步骤', () => {
  const [dish] = parser.parse('蒸蛋\n食材：鸡蛋、水\n1. 打散蛋液\n2. 上锅蒸熟').entries;
  assert.deepEqual(dish.items,[['鸡蛋','用量未写'],['水','用量未写']]);
  assert.ok(dish.raw.includes('2. 上锅蒸熟'));
});

test('从步骤提取明确用量可以覆盖其他食材，保留未知用量', () => {
  const [dish] = parser.parse('桂花藕粉\n1. 倒清水入锅\n2. 加入两勺藕粉，搅匀\n3. 加入少许桂花。').entries;
  assert.deepEqual(dish.items,[['清水','用量未写'],['藕粉','两勺'],['桂花','少许']]);
});

test('面团与馅料分别写食材时，同一道菜保留两段不同的水量', () => {
  const text='鲜肉包子\n【面团】\n食材：面粉300g、水160ml\n揉面\n【馅料】\n食材：猪肉200g、水20ml\n拌匀';
  const parsed=parser.parse(text);
  assert.equal(parsed.ask,false);
  assert.deepEqual(parsed.entries.map(e=>e.name),['鲜肉包子']);
  assert.deepEqual(parsed.whole.items.filter(([name])=>name.endsWith('水')), [['面团 · 水','160 毫升'],['馅料 · 水','20 毫升']]);
});

test('裸编号和并列小标题不能独自决定菜数，整篇与分篇均可恢复', () => {
  for(const marker of [name=>'【'+name+'】', (name,i)=>(i+1)+'. '+name, name=>'## '+name]) {
    const text='我的早餐\n'+marker('调糊',0)+'\n食材：面粉\n1. 拌匀\n'+marker('摊饼',1)+'\n食材：油\n1. 煎熟';
    const parsed=parser.parse(text);
    assert.equal(parsed.ask,true);
    assert.deepEqual(parsed.parts.map(e=>e.name),['调糊','摊饼']);
    assert.equal(parsed.whole.name,'我的早餐');
    assert.equal(parsed.whole.raw,text);
    assert.ok(parsed.parts[0].raw.includes('1. 拌匀'));
    assert.ok(!parsed.parts[1].raw.includes('面粉'));
  }
});

test('作者明确列出的独立菜名优先于每道内部小标题', () => {
  const parsed=parser.parse('两道早餐：\n第一道：肉包\n【面团】\n食材：面粉\n【馅料】\n食材：猪肉\n第二道：米糊\n食材：小米');
  assert.equal(parsed.ask,false);
  assert.deepEqual(parsed.entries.map(e=>e.name),['肉包','米糊']);
  assert.equal(parsed.entries[0].items.length,2);
  assert.deepEqual(parsed.entries[1].items,[['小米','用量未写']]);
});

test('菜数与分段不符时暂停自动分菜，只有步骤时也保留已识别的用量', () => {
  const parsed=parser.parse('视频里有三道菜：\n1. 花卷\n食材：面粉\n2. 米糊\n食材：大米');
  assert.equal(parsed.incomplete,3);
  assert.equal(parsed.ask,true);
  const unnamed=parser.parse('1. 加入两勺藕粉，搅匀\n2. 加热');
  assert.equal(unnamed.whole.name,'');
  assert.deepEqual(unnamed.whole.items,[['藕粉','两勺']]);
  assert.ok(unnamed.whole.raw.includes('2. 加热'));
});
