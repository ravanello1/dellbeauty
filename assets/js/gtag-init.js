/* Marca que o JavaScript está ativo (as animações de entrada dependem disso). */
document.documentElement.classList.add('js');

/* Google tag (Google Ads AW-18009082379) */
window.dataLayer = window.dataLayer || [];
function gtag() { dataLayer.push(arguments); }
gtag('js', new Date());
gtag('config', 'AW-18009082379');

/* Conversão "Clique de saída": registra o clique e depois abre o WhatsApp.
   Abre mesmo se o Google não responder (bloqueador de anúncios, rede lenta). */
function gtag_report_conversion(url) {
  var redirecionou = false;
  var callback = function () {
    if (redirecionou) return;
    redirecionou = true;
    if (typeof url !== 'undefined') window.location = url;
  };
  gtag('event', 'conversion', {
    'send_to': 'AW-18009082379/kNXOCIWU6L8cEIuUs4tD',
    'event_callback': callback,
    'event_timeout': 1000
  });
  setTimeout(callback, 1200);
  return false;
}
