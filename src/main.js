// Puno Na Po: composition root. Lead-owned. The only file that imports every system.
import { emit } from './state.js';
import * as game from './game.js';
import * as input from './input.js';
import * as crowd from './crowd.js';
import * as world from './world.js';
import * as level from './level.js';
import * as entities from './entities.js';
import * as audio from './audio.js';
import * as ui from './ui.js';

audio.initAudio();
ui.initUI();
world.initWorld();
level.initLevel();
crowd.initCrowd();
entities.initEntities();
input.initInput(document.getElementById('stage'));
game.initGame({ level, crowd, entities, world, ui }, document.getElementById('game'));
document.addEventListener('visibilitychange', () => { if (document.hidden) emit('request:pause'); });
game.startLoop();
