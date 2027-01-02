const el = (id) => document.getElementById(id);
const views = document.querySelectorAll('[data-view]');
function show(all) {
  el('ledger').dataset.period = all ? 'all' : 'month';
  for (const v of views)
    v.setAttribute('aria-pressed', String(v.dataset.view === el('ledger').dataset.period));
  el('difference').textContent = all ? '累计票款差额' : '本月票款差额';
  el('total').innerHTML = all ? '¥0<span>.00</span>' : '¥30,000<span>.00</span>';
  el('status').textContent = all ? '票款持平' : '票多于款';
  el('note').textContent = all
    ? '上月预收了 3 万元。两个月合计收款 10 万元，正好等于开票金额。'
    : '本月开票 10 万元，收款 7 万元。单看本月还不能判断对方欠款。';
  el('flip').innerHTML = all ? '只看本月 <span>↺</span>' : '查上月的收款 <span>→</span>';
}
for (const v of views) v.onclick = () => show(v.dataset.view === 'all');
el('flip').onclick = () => {
  show(el('ledger').dataset.period !== 'all');
  if (el('ledger').getBoundingClientRect().bottom > window.innerHeight)
    el('ledger').scrollIntoView({ block: 'center' });
};
const captions = {
  catalog: '业务分类 · 从「未分类」开始整理旧账，点上级分类的数量可以查看所有下级记录。',
  desktop: '已开发票 · 点张数查看红票或作废票。打包时会收齐筛选结果中的所有可用原件。',
  statement: '山岚书店 · 上月预收 3 万元，本月收尾款 7 万元，累计票款持平。',
  customers: '客户台账 · 按名称、税号或联系人搜索，查看各家的票款差额。',
  suppliers: '供应商台账 · 在采购侧单独核对收票金额、付款金额和差额。',
  import: '收款导入 · 找出单位、日期、金额都相同的流水，按原表行号核对，避免重复入账。',
};
const shots = document.querySelectorAll('[data-shot]');
for (const button of shots)
  button.onclick = () => {
    const key = button.dataset.shot;
    for (const other of shots) other.setAttribute('aria-pressed', String(button === other));
    el('photo').src = el('openImage').href = el('big').href = 'img/0.3.0/' + key + '.png';
    el('photo').alt = el('description').textContent = captions[key];
  };
el('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText('npm run demo');
    el('copy').textContent = '已复制';
  } catch {
    const s = getSelection();
    s.selectAllChildren(document.querySelector('.command code'));
    el('copy').textContent = '已选中，请复制';
  }
  setTimeout(() => (el('copy').textContent = '复制命令'), 2500);
};

el('share').onclick = async () => {
  const url = document.querySelector('link[rel=canonical]').href;
  if (navigator.share) {
    try {
      await navigator.share({
        title: '票册 · 开源发票台账',
        text: '开了 10 万的票，本月收 7 万，另外 3 万去哪了？',
        url,
      });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    el('share').textContent = '链接已复制';
    setTimeout(() => (el('share').textContent = '分享示例 ↗'), 2600);
  } catch {
    window.prompt('复制演示链接', url);
  }
};
