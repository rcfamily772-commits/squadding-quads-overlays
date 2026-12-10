const slider = document.querySelector('#throttle');
const status = document.querySelector('#throttle-value');
const face = document.querySelector('#face');
const mode = document.querySelector('#renderer');
const flash = document.querySelector('#blink');
function render() {
  const active = Number(slider.value) >= 95;
  status.textContent = slider.value + '%';
  face.hidden = !active;
  face.src = mode.value === 'digital' ? 'karen-digital.png?v=2' : 'karen-analogue.png?v=2';
  face.classList.toggle('blink', active && flash.checked);
}
for (const control of [slider,mode,flash]) control.addEventListener('input',render);
render();
