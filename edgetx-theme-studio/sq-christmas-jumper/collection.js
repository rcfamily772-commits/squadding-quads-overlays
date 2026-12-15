(() => {
  const controls = document.querySelector('.controls');
  const sizePicker = document.querySelector('#size');
  const buttons = controls.querySelectorAll('button[data-screen]');
  const themes = document.querySelector('.themes');
  const cards = Array.from(themes.querySelectorAll('.theme'));
  const status = document.querySelector('#preview-status');

  function display(screen) {
    const size = sizePicker.value;
    const [width, height] = size.split('x').map(Number);
    const label = screen === 'home' ? 'Home wallpaper' : screen === 'startup' ? 'Startup' : 'Shutdown';
    const dimensions = width + ' × ' + height;
    themes.dataset.size = size;
    buttons.forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.screen === screen));
    });
    cards.forEach(card => {
      const path = 'art/' + card.id + '/' + screen + '-' + size + '.png';
      const name = card.querySelector('h2').textContent;
      const img = card.querySelector('.art img');
      img.width = width;
      img.height = height;
      img.alt = label + ' · ' + name + ' · ' + dimensions;
      img.src = path;
      card.querySelectorAll('.art, .original').forEach(link => {
        link.href = path;
        link.setAttribute('aria-label', 'Open ' + img.alt + ' PNG');
      });
      card.querySelector('.resolution').textContent = dimensions;
    });
    status.textContent = label + ' preview for all three themes, ' + dimensions + ' pixels.';
  }

  buttons.forEach(button => button.addEventListener('click', () => display(button.dataset.screen)));
  sizePicker.addEventListener('change', () => display(controls.querySelector('[aria-pressed="true"]').dataset.screen));
  controls.hidden = false;
  display('startup');
})();
