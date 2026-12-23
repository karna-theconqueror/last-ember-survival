import './styles.css';
import { Game } from './game/Game';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');

if (!canvas) {
  throw new Error('Missing #game-canvas element.');
}

try {
  const game = new Game(canvas);
  game.start();

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      game.dispose();
    });
  }
} catch (error) {
  const panel = document.getElementById('webgl-error');
  const message = document.getElementById('webgl-error-message');
  if (message) {
    message.textContent =
      error instanceof Error
        ? `WebGL could not start: ${error.message}. Enable hardware acceleration or try another browser.`
        : 'WebGL could not start. Enable hardware acceleration or try another browser.';
  }
  panel?.classList.remove('hidden');
  console.error(error);
}
