// Contexto de Audio
let audioCtx;
let reverbInput;
const activeVoices = {};

// 8-bit square voice with delayed vibrato and a small room
const VIBRATO = {
    rateHz: 5.4,
    delaySeconds: 0.22,
    rampSeconds: 0.45,
    depthCents: 20
};
const REVERB = {
    send: 0.55,
    wet: 0.5,
    seconds: 0.85,
    preDelaySeconds: 0.012
};

// Frecuencias extendidas (C4 hasta B6)
const frequencies = {
    'C4': 261.63, 'Cs4': 277.18, 'D4': 293.66, 'Ds4': 311.13, 'E4': 329.63, 'F4': 349.23,
    'Fs4': 369.99, 'G4': 392.00, 'Gs4': 415.30, 'A4': 440.00, 'As4': 466.16, 'B4': 493.88,
    
    'C5': 523.25, 'Cs5': 554.37, 'D5': 587.33, 'Ds5': 622.25, 'E5': 659.25, 'F5': 698.46,
    'Fs5': 739.99, 'G5': 783.99, 'Gs5': 830.61, 'A5': 880.00, 'As5': 932.33, 'B5': 987.77,
    
    'C6': 1046.50, 'Cs6': 1108.73, 'D6': 1174.66, 'Ds6': 1244.51, 'E6': 1318.51, 'F6': 1396.91,
    'Fs6': 1479.98, 'G6': 1567.98
};

// Mapeo por Código Físico (e.code)
const keyMap = {
    // --- FILA INFERIOR ---
    'KeyZ': 'C4', 'KeyS': 'Cs4', 'KeyX': 'D4', 'KeyD': 'Ds4', 'KeyC': 'E4', 'KeyV': 'F4',
    'KeyG': 'Fs4', 'KeyB': 'G4', 'KeyH': 'Gs4', 'KeyN': 'A4', 'KeyJ': 'As4', 'KeyM': 'B4',
    'Comma': 'C5', 'KeyL': 'Cs5', 'Period': 'D5', 'Semicolon': 'Ds5', 'Slash': 'E5',
    
    // --- FILA SUPERIOR ---
    'KeyQ': 'C5', 'Digit2': 'Cs5', 'KeyW': 'D5', 'Digit3': 'Ds5', 'KeyE': 'E5', 'KeyR': 'F5',
    'Digit5': 'Fs5', 'KeyT': 'G5', 'Digit6': 'Gs5', 'KeyY': 'A5', 'Digit7': 'As5', 'KeyU': 'B5',
    'KeyI': 'C6', 'Digit9': 'Cs6', 'KeyO': 'D6', 'Digit0': 'Ds6', 'KeyP': 'E6', 
    'BracketLeft': 'F6', 'Equal': 'Fs6', 'BracketRight': 'G6'
};

function createImpulseResponse() {
    const length = Math.floor(audioCtx.sampleRate * REVERB.seconds);
    const buffer = audioCtx.createBuffer(2, length, audioCtx.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
        const data = buffer.getChannelData(channel);
        let smoothed = 0;
        for (let i = 0; i < length; i++) {
            const progress = i / length;
            smoothed = smoothed * 0.55 + (Math.random() * 2 - 1) * 0.45;
            data[i] = smoothed * Math.pow(1 - progress, 2.8);
        }
    }
    return buffer;
}

// Inicialización silenciosa e inteligente
function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const compressor = audioCtx.createDynamicsCompressor();
        compressor.connect(audioCtx.destination);
        window.masterOut = compressor;

        const preDelay = audioCtx.createDelay(0.05);
        preDelay.delayTime.value = REVERB.preDelaySeconds;
        const convolver = audioCtx.createConvolver();
        convolver.buffer = createImpulseResponse();
        const wetGain = audioCtx.createGain();
        wetGain.gain.value = REVERB.wet;
        preDelay.connect(convolver);
        convolver.connect(wetGain);
        wetGain.connect(compressor);
        reverbInput = preDelay;
    }
    // Asegurar que si está suspendido (autoplay policy), se reanude
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

function playNote(note) {
    // Intentamos iniciar el audio con cada nota
    initAudio();

    if (!frequencies[note]) return;
    if (activeVoices[note]) return;

    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(frequencies[note], audioCtx.currentTime);

    const now = audioCtx.currentTime;
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(0.2, now + 0.02);
    gainNode.gain.linearRampToValueAtTime(0.15, now + 0.3);

    osc.connect(gainNode);
    gainNode.connect(window.masterOut || audioCtx.destination);

    const sendGain = audioCtx.createGain();
    sendGain.gain.value = REVERB.send;
    gainNode.connect(sendGain);
    sendGain.connect(reverbInput);

    // Delayed vibrato: silent at attack, swells in just after the note speaks
    const vibrato = audioCtx.createOscillator();
    vibrato.type = 'sine';
    vibrato.frequency.value = VIBRATO.rateHz;
    const vibratoGain = audioCtx.createGain();
    vibratoGain.gain.setValueAtTime(0, now);
    vibratoGain.gain.setValueAtTime(0, now + VIBRATO.delaySeconds);
    vibratoGain.gain.linearRampToValueAtTime(
        VIBRATO.depthCents, now + VIBRATO.delaySeconds + VIBRATO.rampSeconds);
    vibrato.connect(vibratoGain);
    vibratoGain.connect(osc.detune);

    osc.start();
    vibrato.start(now);
    activeVoices[note] = {
        osc, vibrato, gainNode,
        nodes: [osc, gainNode, sendGain, vibrato, vibratoGain]
    };

    const keyElements = document.querySelectorAll(`[data-note="${note}"]`);
    keyElements.forEach(el => el.classList.add('active'));
}

function stopNote(note) {
    // Si no hay audio context, no hay nada que parar
    if (!activeVoices[note] || !audioCtx) return;

    const voice = activeVoices[note];
    const { gainNode } = voice;
    const now = audioCtx.currentTime;
    const releaseTime = 0.15;

    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(gainNode.gain.value, now);
    gainNode.gain.linearRampToValueAtTime(0, now + releaseTime);

    voice.osc.stop(now + releaseTime);
    voice.vibrato.stop(now + releaseTime);

    setTimeout(() => {
        voice.nodes.forEach(node => node.disconnect());
    }, releaseTime * 1000 + 100);

    delete activeVoices[note];

    const keyElements = document.querySelectorAll(`[data-note="${note}"]`);
    keyElements.forEach(el => el.classList.remove('active'));
}

// Event Listeners
window.addEventListener('keydown', (e) => {
    const code = e.code;
    if (!e.metaKey && !e.ctrlKey && keyMap[code]) {
        e.preventDefault();
        playNote(keyMap[code]);
    }
});

window.addEventListener('keyup', (e) => {
    const code = e.code;
    if (keyMap[code]) {
        stopNote(keyMap[code]);
    }
});

// Detener todas las notas cuando la ventana pierde el foco
function stopAllNotes() {
    Object.keys(activeVoices).forEach(note => {
        stopNote(note);
    });
}
window.addEventListener('blur', stopAllNotes);

document.querySelectorAll('.white-key, .black-key').forEach(key => {
    // mousedown / touchstart sirven como "gesto de usuario" para desbloquear audio
    const press = (e) => {
        // e.preventDefault(); // Opcional, cuidado con bloquear scroll táctil
        const note = key.dataset.note;
        playNote(note);
    };
    
    const release = () => {
        const note = key.dataset.note;
        stopNote(note);
    };

    key.addEventListener('mousedown', press);
    key.addEventListener('mouseup', release);
    key.addEventListener('mouseleave', release);
    
    key.addEventListener('touchstart', (e) => {
        e.preventDefault(); // Evita scroll y mouse emulation
        press(e);
    });
    key.addEventListener('touchend', (e) => {
        e.preventDefault();
        release();
    });
});