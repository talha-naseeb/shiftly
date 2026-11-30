// Shiftly marketing site — demo form is presentational: it confirms receipt
// with a toast (the product's notification pattern). Wire the form to a real
// endpoint/CRM before relying on it for lead capture — see README.md.
(function () {
  var form = document.getElementById('demo-form');
  var toast = document.getElementById('toast');
  if (!form || !toast) return;

  var timer = null;
  function showToast(message) {
    toast.querySelector('.toast-card').textContent = message;
    toast.classList.add('show');
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(function () {
      toast.classList.remove('show');
    }, 5000);
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var message = form.getAttribute('data-success') || 'Thanks — your demo request has been received.';
    showToast(message);
    form.reset();
  });
})();
