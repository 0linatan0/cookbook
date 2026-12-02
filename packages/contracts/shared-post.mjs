import {AppError,canonicalSource} from './index.mjs';

const linksInText = /(?:https?:\/\/|\bwww\.|\b(?:xhslink\.com|v\.douyin\.com|b23\.tv)\/)[^\s<>"`“”‘’【】《》「」（），。；！？、：]+/giu;
const wrapper = /(?:复制(?:本条|这条|此条|该条)?(?:信息|文本|口令|链接)[，,、\s]*(?:然后)?(?:打开|去)|(?:点击|点击这里)[，,\s]*(?:链接|查看)[，,\s]*(?:打开|进入)|(?:^|[，,。！!\s])打开[【「“]?\s*(?:小红书|抖音|哔哩哔哩|快手))/u;

function trimLink(match) {
  let value=match.replace(/[.,;:!?']+$/u,'');
  // Markdown 或英文括号有时紧跟在网址后面，网址自身成对的括号需要保留。
  for (const [open,close] of [['(',')'],['[',']']]) {
    let balance=0;
    for(const ch of value) balance+=(ch===open)-(ch===close);
    while(balance<0 && value.endsWith(close)) {value=value.slice(0,-1);balance++;}
  }
  return value;
}

function readClipboard(value) {
  const urls=[];
  let title='';
  const lines=[];
  for (const original of value.split(/\r\n?|\n/)) {
    // Markdown 的标签可能本身也是网址；原帖应取圆括号中的目标。
    const markup=original.replace(/\[([^\]\n]*)\]\(\s*(?=<?(?:https?:\/\/|www\.))/giu,(_,label)=>
      /^(?:https?:\/\/|www\.)/i.test(label.trim())?' ':label+' ');
    const countBefore=urls.length;
    let line=markup.replace(linksInText,match=>{
      // 有些分享口令直接挨着短链，没有空格。
      const beforeInstruction=match.split(/(?=复制(?:本条|这条|此条|该条)(?:信息|文本|口令|链接)|点击链接|快[来去](?:小红书|抖音|快手))/u,1)[0];
      const link=trimLink(beforeInstruction);
      const url=canonicalSource(/^https?:\/\//i.test(link)?link:'https://'+link);
      if(url.length>4096) throw new AppError(400,'原帖链接过长，请检查分享文字中的网址。');
      urls.push(url);
      return match.slice(link.length);
    });
    if(line!==original || wrapper.test(line) || /[|｜]\s*小红书|发布了一篇小红书笔记/.test(line)) {
      // 分享口令常与标题或步骤在同一行，只移除口令本身。
      line=line.replace(/(?:复制(?:本条|这条|此条|该条)?(?:信息|文本|口令|链接)[，,、\s]*(?:然后)?(?:打开|去)|(?:点击链接[，,、\s]*)?打开)[【「“]?\s*(?:小红书|抖音|哔哩哔哩|快手)[】」”]?\s*(?:app)?\s*(?:查看|观看|搜索)?(?:精彩内容|更多内容|完整内容|原帖|笔记|视频)?[！!。]?/giu,'');
      line=line.replace(/(?:原帖(?:链接)?|原址|分享链接|笔记链接)[：:]\s*(?=$|[。；，,])/gu,'').replace(/\[([^\]]+)\]\(\s*\)/g,'$1');
      // 从“标题 + 链接 + 邀请语”中取出标题。整行本来就是步骤时保留正文。
      const invite=line.search(/(?:快来|快去)(?:小红书|抖音|快手)(?:来|上)?(?:查看|看看|观看)/u);
      if(invite>=0) {
        const prefix=line.slice(0,invite).trim().replace(/[()<>[\]，,。\s]+$/gu,'');
        const postfix=line.slice(invite).replace(/^(?:快来|快去)(?:小红书|抖音|快手)(?:来|上)?(?:查看|看看|观看)[，,：:\s]*/u,'');
        const recipeLine=/(?:食材|用料|做法|步骤)[：:]|^\d+[.、]|(?:分钟|小时|毫升|搅拌|关火|冷藏|备用)/u;
        line=[prefix && (prefix.length>80 || recipeLine.test(prefix)) ? prefix : '',/^x+(?:\s*这种)?[。！!]?$/i.test(postfix)?'':postfix].filter(Boolean).join(' ');
        if(prefix && !recipeLine.test(prefix) && prefix.length<=80) title=prefix;
      }
      const card=line.match(/^\s*\d*\s*【(.+?)\s*(?:[-－]\s*[^【】]*?)?\s*[|｜]\s*(?:小红书|抖音|哔哩哔哩)(?:\s*[-－]\s*[^】]+)?】/);
      if(card) {title=card[1].trim();line=line.replace(card[0],'');}
      line=line.replace(/[^。！!\n]{0,80}发布了(?:一篇|一个)(?:小红书)?(?:笔记|视频)[，,]\s*快来(?:看|围观)(?:吧)?[！!]?/gu,'');
      if(markup!==original) line=line.replace(/(?:^|\s)[)>]+(?=$|[\s，。])/gu,' ');
      line=line.replace(/(\p{Extended_Pictographic})\s*[A-Za-z0-9_+-]{5,}\s*\1/gu,'');
      const possibleTitle=line.trim().replace(/[，,。\s]+$/u,'');
      if (!title && urls.length>countBefore && /^[\p{L}][\p{L}\p{N} ·-]{0,39}$/u.test(possibleTitle)
          && !/^(?:将|把|先|再|倒入|加入|搅拌|静置|搅匀|放入)|分钟|小时/.test(possibleTitle)) {
        title=possibleTitle;
        line='';
      }
      if (/^[\s\p{P}\p{S}\d]*$/u.test(line)) line='';
    }
    lines.push(line.trimEnd());
  }
  return {urls,body:lines.join('\n').trim(),title};
}

export function sharedPost({text='',url='',selectedUrl}) {
  const main=readClipboard(text),extra=readClipboard(url);
  if(url.trim() && !extra.urls.length && /^[a-z][a-z\d+.\-]*:/i.test(url.trim())) {
    throw new AppError(400,'原帖需要是 http 或 https 链接。');
  }
  const urls=[...new Set([...extra.urls,...main.urls])];
  const picked=selectedUrl ? canonicalSource(selectedUrl) : null;
  if(picked && !urls.includes(picked)) throw new AppError(400,'选择的链接与当前分享文字不一致，请重新整理。');
  const explicit=extra.urls.length===1 && /^\s*(?:https?:\/\/|www\.)\S+\s*$/i.test(url);
  const chosen=picked || (explicit?extra.urls[0]:urls.length===1?urls[0]:'');
  let recipeText=main.body;
  // 第二栏可直接贴分享卡片，也可贴正文。卡片标题只在没有菜谱正文时作为菜名提示。
  if(extra.body && extra.body!==recipeText) {
    recipeText=[recipeText,extra.body].filter(Boolean).join('\n');
  }
  const title=main.title || extra.title;
  if(title && recipeText && !recipeText.includes('\n') && !/[：:]/.test(recipeText)) recipeText='菜名：'+title+'\n'+recipeText;
  if(title && !recipeText) recipeText='菜名：'+title;
  else if(title && /^(?:食材|用料|步骤|做法)[：:]|^\d+[.、]\s/u.test(recipeText)) recipeText='菜名：'+title+'\n'+recipeText;
  const original=[text,url && url!==chosen?url:''].filter(Boolean).join('\n');
  if(original.length>80000) throw new AppError(400,'这次粘贴的内容超过 8 万字，请分开收录。');
  return {url:chosen,urls,recipeText,original};
}
