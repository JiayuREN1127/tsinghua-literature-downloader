// Alma service names are hints. Check the real destination, article and entitlement again.
const providers = [
  ['ebsco', /ebsco/i, /(^|\.)ebsco\.com$/],
  ['proquest', /proquest|abi\/inform/i, /(^|\.)proquest\.com$/],
  ['sage', /\bsage\b|易阅通/i, /^sage\.cnpereading\.com$/],
  ['wiley', /wiley/i, /(^|\.)onlinelibrary\.wiley\.com$/],
  ['springer', /springerlink|springer journals/i, /^(?:link|rd)\.springer\.com$/],
  ['tandfonline', /taylor.*francis|tandfonline/i, /(^|\.)tandfonline\.com$/],
  ['nature', /nature journals|nature publishing/i, /(^|\.)nature\.com$/],
  ['sciencedirect', /sciencedirect|elsevier/i, /(^|\.)sciencedirect\.com$/],
  ['oxford', /oxford/i, /^academic\.oup\.com$/],
  ['jstor', /jstor/i, /(^|\.)jstor\.org$/],
];
export const providerFor = host => providers.find(([, , re]) => re.test(host))?.[0];
export const resolver = doi =>
  'https://tsinghua.alma.exlibrisgroup.com.cn/view/uresolver/86THU_INST/openurl?rft_id=info:doi/' +
  doi.split('/').map(encodeURIComponent).join('/') + '&svc_dat=single_service';

// Separate multiple coverage intervals. Unknown and boundary years require a live probe.
export function covered(text, year, now = new Date().getFullYear()) {
  if (!year || !text) return true;
  const embargo = text.match(/most recent\s+(\d+)\s+year/i);
  if (embargo && year > now - Number(embargo[1])) return false;
  const ranges = text.split(/(?=available from|可用时间从)/i).filter(s => /^(available from|可用时间从)/i.test(s));
  return !ranges.length || ranges.some(s => {
    const start = s.match(/(?:from|从)\s*:?\s*((?:19|20)\d\d)/i);
    const end = s.match(/(?:until|to|至)\s*:?\s*((?:19|20)\d\d)/i);
    return (!start || year >= +start[1]) && (!end || year <= +end[1]);
  });
}

export function routes(links, year) {
  return links.flatMap(link => {
    const rank = providers.findIndex(([, re]) => re.test(link.name));
    if (rank < 0 || !covered(link.coverage, year)) return [];
    return [{ ...link, rank, db: providers[rank][0] }];
  }).sort((a,b) => a.rank - b.rank);
}

// Only service labels and coverage leave the browser. Never persist signed resolver URLs.
export function readServices() {
  if (location.hostname !== 'tsinghua.alma.exlibrisgroup.com.cn') return [];
  const text = document.body?.innerText || '';
  const links = [...document.links].map((a,index) => ({
    index, name:a.innerText.trim().slice(0,140), href:a.href
  })).filter(a => /^https:\/\/tsinghua\.alma\.exlibrisgroup\.com\.cn\/view\/action\/uresolver/i.test(a.href)
    && !/license|show all|show less/i.test(a.name));
  let pos = 0;
  return links.slice(0,40).map(({index,name},i) => {
    const start = text.indexOf(name,pos);
    if (start < 0) return {index,name,coverage:''};
    pos = start + name.length;
    const end = links[i+1] ? text.indexOf(links[i+1].name,pos) : text.length;
    const coverage = text.slice(pos,end < 0 ? pos : end).split(/public notes|https?:/i)[0].trim().slice(0,420);
    return {index,name,coverage};
  });
}
