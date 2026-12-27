const CONSENT_KEY = 'dentaldatalab.analyticsConsent.v1';
const GA_ID = 'G-S4HV40Z41Z';
function readConsent() {
  try { return localStorage.getItem(CONSENT_KEY); } catch { return null; }
}
function saveConsent(value) {
  try { localStorage.setItem(CONSENT_KEY, value); return true; } catch { return false; }
}
function referrerOrigin(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) ? url.origin + '/' : '';
  } catch { return ''; }
}
function loadAnalytics() {
  if (location.hostname !== 'dentaldatalab.com') return;
  const section = location.pathname.split('/')[1];
  const allowed = ['conditions', 'regions', 'clinics', 'hospitals', 'reports', 'questions', 'guides', 'about', 'privacy', 'data', 'for-clinics'].includes(section) ? section : '';
  const page = location.origin + (location.pathname === '/' ? '/' : allowed ? '/' + allowed + '/' : '/other/');
  const referrer = referrerOrigin(document.referrer);
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag('set', { page_location: page, page_referrer: referrer, page_title: 'Dental Data Lab', send_page_view: false });
  gtag('js', new Date());
  gtag('config', GA_ID, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false, page_location: page, page_referrer: referrer, page_title: 'Dental Data Lab' });
  gtag('event', 'page_view', { page_location: page, page_referrer: referrer, page_title: 'Dental Data Lab' });
  const script = document.createElement('script');
  script.async = true;
  script.referrerPolicy = 'origin';
  script.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_ID);
  document.head.append(script);
}
function showSettings(focus = false) {
  const existing = document.getElementById('analytics-consent');
  if (existing) { if (focus) existing.focus(); return; }
  const panel = document.createElement('section');
  panel.id = 'analytics-consent';
  panel.className = 'analytics-consent';
  panel.setAttribute('aria-label', '방문 분석 선택');
  panel.tabIndex = -1;
  panel.innerHTML = `<strong>선택적 방문 분석</strong><p>동의하면 Google Analytics가 방문·기기 정보를 처리하고 분석 쿠키를 사용합니다. 검색어와 URL 매개변수는 보내지 않도록 설정합니다. 거부해도 서비스를 이용할 수 있습니다. <a href="/privacy/">자세히 보기</a></p><div class="analytics-consent-actions"><button type="button" data-choice="denied">거부</button><button type="button" data-choice="granted">동의</button></div><p class="analytics-consent-status" role="status"></p>`;
  document.body.append(panel);
  panel.querySelectorAll('[data-choice]').forEach(button => button.addEventListener('click', () => {
    const choice = button.dataset.choice;
    if (choice === 'denied') window['ga-disable-' + GA_ID] = true;
    if (!saveConsent(choice)) {
      panel.querySelector('[role="status"]').textContent = '선택을 저장하지 못했습니다. 브라우저 저장 설정을 확인해 주세요.';
      return;
    }
    location.reload();
  }));
  if (focus) panel.focus();
}
function init() {
  const footer = document.querySelector('footer .footer-links') || document.querySelector('footer');
  if (footer) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'analytics-settings';
    button.textContent = '방문 분석 선택 변경';
    button.addEventListener('click', () => showSettings(true));
    footer.append(button);
  }
  const choice = readConsent();
  if (choice === 'granted') loadAnalytics();
  else if (choice !== 'denied') showSettings();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
