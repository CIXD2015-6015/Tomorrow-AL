// Page elements and settings
const thought = document.querySelector("#thought");
const shapes = document.querySelector("#shapes");
const thoughtBox = thought.parentElement;
const goodNight = document.querySelector("#good-night");
const page = document.querySelector(".page");
const writing = document.querySelector("#writing");
const dayTitle = document.querySelector("#day-title");
const nightScreen = document.querySelector("#night-screen");
const nightTitle = document.querySelector("#night-title");
const nightThought = document.querySelector("#night-thought");
const startNewDay = document.querySelector("#start-new-day");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const storageKey = "tomorrow-reflection";
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter() : null;

const colors = ["amber", "gold", "mauve"];
const kinds = ["rectangle", "triangle", "circle"];
const sizeRatios = [.19, .14, .18, .22, .08, .16, .2, .12];
const tilts = [0, -14, 0, 45, -18, 0, 12, 0];
const pile = [];
let nextLaunchTime = 0;
let previousCharacters = [];

// The pile records a height for every pixel column above the writing box.
let surface = [];
let floor = 0;
let floorLeft = 0;
let floorWidth = 0;
let pieceScale = 0;
let canvasFull = false;

// Shape placement
function getProfile(kind, size, tilt) {
    const half = size / 2;
    if (kind === "circle") {
        const radius = Math.floor(half);
        return Array.from({ length: radius * 2 + 1 }, (_, index) => {
            const offset = index - radius;
            const edge = Math.sqrt(half ** 2 - offset ** 2);
            return { offset, top: -edge, bottom: edge };
        });
    }

    const corners = kind === "triangle"
        ? [[0, -half], [half, half], [-half, half]]
        : [[-half, -half], [half, -half], [half, half], [-half, half]];
    const radians = tilt * Math.PI / 180;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    const vertices = corners.map(([x, y]) => [
        x * cosine - y * sine,
        x * sine + y * cosine
    ]);
    const xValues = vertices.map(([x]) => x);
    const firstColumn = Math.ceil(Math.min(...xValues));
    const lastColumn = Math.floor(Math.max(...xValues));
    const profile = [];

    for (let offset = firstColumn; offset <= lastColumn; offset += 1) {
        const edges = [];
        vertices.forEach(([x1, y1], index) => {
            const [x2, y2] = vertices[(index + 1) % vertices.length];
            if (offset < Math.min(x1, x2) || offset > Math.max(x1, x2)) return;

            if (x1 === x2) {
                edges.push(y1, y2);
            } else {
                edges.push(y1 + (y2 - y1) * (offset - x1) / (x2 - x1));
            }
        });
        if (edges.length) {
            profile.push({ offset, top: Math.min(...edges), bottom: Math.max(...edges) });
        }
    }
    return profile;
}

function findLanding(piece, size) {
    const profile = getProfile(piece.kind, size, piece.tilt);
    const topEdge = Math.min(...profile.map(column => column.top));
    const left = floorLeft - profile[0].offset;
    const right = floorLeft + floorWidth - 1 - profile.at(-1).offset;
    const preferredX = left + (right - left) * piece.aim;
    let bestX = left;
    let bestY = 0;
    let bestCost = Infinity;

    for (let x = left; x <= right; x += 1) {
        let y = floor;
        for (const { offset, bottom } of profile) {
            y = Math.min(y, surface[x + offset] - bottom);
        }
        if (y + topEdge < 0) continue;

        // Prefer the launch column, with some leeway to fill nearby gaps.
        const cost = Math.abs(x - preferredX) * .62 + floor - y;
        if (cost < bestCost) {
            bestX = x;
            bestY = y;
            bestCost = cost;
        }
    }

    return Number.isFinite(bestCost) ? { profile, x: bestX, y: bestY } : null;
}

function placePiece(piece) {
    const size = Math.max(1, Math.round(pieceScale * piece.sizeRatio));
    const smallSize = Math.max(1, Math.round(pieceScale * .065));
    const sizes = new Set([size, Math.max(smallSize, Math.round(size * .72)), smallSize]);

    for (const candidateSize of sizes) {
        const landing = findLanding(piece, candidateSize);
        if (!landing) continue;
        setLanding(piece, candidateSize, landing);
        return true;
    }
    return false;
}

function setLanding(piece, size, { profile, x, y }) {
    piece.coverage = 0;
    for (const { offset, top } of profile) {
        const column = x + offset;
        piece.coverage += surface[column] - (y + top);
        surface[column] = y + top;
    }

    piece.node.style.width = `${size}px`;
    piece.node.style.left = `${x - size / 2}px`;
    piece.node.style.top = `${y - size / 2}px`;
}

function rebuildPile() {
    const canvasWidth = shapes.clientWidth;
    floor = thoughtBox.offsetTop - shapes.offsetTop;
    floorLeft = thoughtBox.offsetLeft;
    floorWidth = thoughtBox.offsetWidth;
    pieceScale = Math.min(canvasWidth, floor * 1.45);
    canvasFull = true;

    // Preserve every existing piece if the viewport becomes smaller.
    while (pieceScale >= 1) {
        surface = new Array(canvasWidth).fill(floor);
        if (pile.every(placePiece)) {
            canvasFull = false;
            return;
        }
        pieceScale *= .8;
    }
}

// Shape animation and lighting
function makeShape(kind, color, tilt) {
    const shape = document.createElement("span");
    shape.className = `shape ${kind}`;
    shape.style.setProperty("--color", `var(--${color})`);
    shape.style.setProperty("--tilt", `${tilt}deg`);
    return shape;
}

function resetPile() {
    for (const piece of pile) {
        const { node } = piece;
        if (reducedMotion.matches) {
            node.remove();
        } else {
            const fade = node.animate({ opacity: [1, 0] }, {
                duration: 220, easing: "ease-out", fill: "forwards"
            });
            const remove = () => node.remove();
            fade.finished.then(remove, remove);
        }
    }
    pile.length = 0;
    nextLaunchTime = 0;
    rebuildPile();
}

function updateDusk() {
    const area = Math.max(1, floorWidth * floor);
    let covered = 0;
    let allLanded = pile.length > 0;

    for (const piece of pile) {
        if (piece.landed) covered += piece.coverage;
        else allLanded = false;
    }

    const night = page.classList.contains("is-night");
    const progress = night || (canvasFull && allLanded) ? 1 : Math.min(1, covered / (area * .88));
    document.documentElement.style.setProperty("--dusk", `${progress * 100}%`);
}

function animateFall(piece) {
    const { node, tilt } = piece;
    const now = performance.now();
    const delay = Math.max(0, nextLaunchTime - now);
    nextLaunchTime = now + delay + 32;

    const fall = node.animate(
        [
            {
                transform: `translateY(-${shapes.clientHeight + 28}px) rotate(${tilt}deg)`,
                easing: "cubic-bezier(.47, .05, .81, .66)"
            },
            {
                offset: .84,
                transform: `translateY(-14px) rotate(${tilt}deg)`,
                easing: "cubic-bezier(.15, .64, .32, 1)"
            },
            { transform: `translateY(0) rotate(${tilt}deg)` }
        ],
        { duration: 820, delay, fill: "backwards" }
    );
    fall.addEventListener("finish", () => {
        piece.landed = true;
        updateDusk();
    }, { once: true });
}

function stackShape(animate) {
    if (canvasFull) return false;

    const index = pile.length;
    const kind = kinds[index % kinds.length];
    const tilt = kind === "circle" ? 0 : tilts[index % tilts.length];
    const color = colors[(index + Math.floor(index / kinds.length)) % colors.length];
    const node = makeShape(kind, color, tilt);
    const willAnimate = animate && !reducedMotion.matches;
    const piece = {
        node,
        kind,
        tilt,
        sizeRatio: sizeRatios[index % sizeRatios.length],
        aim: (.28 + index * .618034) % 1,
        landed: !willAnimate
    };

    if (!placePiece(piece)) {
        canvasFull = true;
        return false;
    }

    pile.push(piece);
    shapes.append(node);
    if (willAnimate) animateFall(piece);
    return true;
}

function addShapes(count, animate = true) {
    for (let index = 0; index < count; index += 1) {
        if (!stackShape(animate)) break;
    }
}

// Writing and the saved draft
function splitCharacters(text) {
    return segmenter
        ? Array.from(segmenter.segment(text), ({ segment }) => segment)
        : Array.from(text);
}

function readDraft() {
    try {
        return localStorage.getItem(storageKey) || "";
    } catch {
        return "";
    }
}

function saveDraft(text) {
    try {
        if (text.trim()) localStorage.setItem(storageKey, text);
        else localStorage.removeItem(storageKey);
    } catch {
        // The animation works even when draft storage is unavailable.
    }
}

function addedCharacters(previous, current) {
    let start = 0;
    let beforeEnd = previous.length;
    let afterEnd = current.length;

    while (start < beforeEnd && start < afterEnd && previous[start] === current[start]) {
        start += 1;
    }
    while (beforeEnd > start && afterEnd > start && previous[beforeEnd - 1] === current[afterEnd - 1]) {
        beforeEnd -= 1;
        afterEnd -= 1;
    }

    return afterEnd - start;
}

function updateGoodNight() {
    goodNight.inert = (thought.value.match(/\p{L}/gu)?.length ?? 0) < 10;
}

function updateWriting() {
    const text = thought.value;
    const characters = splitCharacters(text);
    updateGoodNight();

    if (text.trim()) {
        addShapes(addedCharacters(previousCharacters, characters));
    } else if (pile.length > 0) {
        resetPile();
    }

    previousCharacters = characters;
    saveDraft(text);
    updateDusk();
}

function onWrite(event) {
    if (!event.isComposing) updateWriting();
}

// Switching between writing, night, and a new day
function enterNight() {
    nightThought.textContent = thought.value.trim();
    nightScreen.scrollTop = 0;
    nightThought.scrollTop = 0;
    nightScreen.inert = false;
    page.classList.add("is-night");
    updateDusk();
    nightTitle.focus({ preventScroll: true });
    writing.inert = true;
}

function resumeWriting(focusTarget = thought) {
    writing.inert = false;
    page.classList.remove("is-night");
    updateDusk();
    focusTarget.focus({ preventScroll: true });
    nightScreen.inert = true;
}

function beginNewDay() {
    thought.value = "";
    updateWriting();
    resumeWriting(dayTitle);
}

// Restore the page, then listen for user actions.
const draft = readDraft();
thought.value = draft.trim() ? draft : "";
previousCharacters = splitCharacters(thought.value);
updateGoodNight();
rebuildPile();
addShapes(previousCharacters.length, false);
updateDusk();

new ResizeObserver(() => {
    rebuildPile();
    updateDusk();
}).observe(shapes);

thought.addEventListener("input", onWrite);
thought.addEventListener("compositionend", onWrite);
goodNight.addEventListener("click", enterNight);
startNewDay.addEventListener("click", beginNewDay);
nightScreen.addEventListener("keydown", event => {
    if (event.key === "Escape") resumeWriting();
});
