(() => {
  const controls = document.querySelector('.controls');
  const picker = document.querySelector('#size');
  const fixedSize = document.querySelector('#fixed-size');
  const buttons = controls.querySelectorAll('button[data-screen]');
  const themes = document.querySelector('.themes');
  const cards = [...themes.querySelectorAll('.theme')];
  const status = document.querySelector('#preview-status');
  let current = controls.querySelector('[aria-pressed="true"]');

  function display(button) {
    const screen = button.dataset.screen;
    const mock = ['widgets', 'models', 'monitor'].includes(screen);
    const size = mock ? '480x272' : picker.value;
    const label = button.textContent;
    const [width, height] = size.split('x').map(Number);
    const dimensions = width + ' × ' + height;
    picker.hidden = mock;
    fixedSize.hidden = !mock;
    themes.dataset.size = size;
    current.setAttribute('aria-pressed', 'false');
    current = button;
    current.setAttribute('aria-pressed', 'true');

    cards.forEach(card => {
      const path = 'art/' + card.id + '/' + screen + (mock ? '' : '-' + size) + '.webp';
      const name = card.querySelector('h2').textContent;
      const img = card.querySelector('.art img');
      img.width = width;
      img.height = height;
      img.alt = name + ' · ' + label + (mock ? ' illustration' : ' wallpaper') + ' · ' + dimensions;
      img.src = path;
      card.querySelectorAll('.art, .original').forEach(link => {
        link.href = path;
        link.setAttribute('aria-label', 'Open ' + img.alt);
      });
      card.querySelector('.resolution').textContent = dimensions;
    });
    status.textContent = label + (mock ? ' illustration' : ' preview') + ' for both themes, ' + dimensions + ' pixels.';
  }

  buttons.forEach(button => button.addEventListener('click', () => display(button)));
  picker.addEventListener('change', () => display(current));
  controls.hidden = false;
  if (picker.value !== themes.dataset.size) display(current);
})();
