// ==================== Supabase Init ====================
const SUPABASE_URL = 'https://kgwlzvmnvlzrpjatnfmt.supabase.co';
const SUPABASE_KEY = 'sb_publishable_rLsCWwHlvRDFLHa7xnV9ZQ_9HA834a-';
let sb = null;
try {
    if (window.supabase && window.supabase.createClient) {
        sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    } else {
        console.warn('Supabase 라이브러리가 로드되지 않았습니다. DB 없이 동작합니다.');
    }
} catch (e) {
    console.warn('Supabase 초기화 실패, DB 없이 동작합니다:', e);
}

// ==================== Emoji (Twemoji) ====================
// 로컬에 받아둔 Microsoft Fluent 3D 이모지 목록 (codepoint 키)
const FLUENT3D = new Set([
    '1f305','1f319','1f384','1f324','1f326','1f327','1f328','1f338','1f35a','1f373','1f37d',
    '1f389','1f3ac','1f3b2','1f3e8','1f446','1f495','1f497','1f4a7','1f4aa','1f4ca','1f4cc','1f4d2','1f4da','1f516',
    '1f4d6','1f4d7','1f4f7','1f4f8','1f50d','1f525','1f5d1','1f60a','1f622','1f624',
    '1f504','1f50a','1f62e-200d-1f4a8','1f634','1f912','1f917','1f929','1f963','1f969','1f970',
    '1f97a','1f9c8','2600','2601','26a0','26c5','270f','2728','2744'
]);

let _emojiTimer = null;
let _emojiObserver = null;
function refreshEmoji() {
    if (!window.twemoji) return;
    // 너무 자주 호출되는 걸 방지하기 위해 약간 디바운스
    clearTimeout(_emojiTimer);
    _emojiTimer = setTimeout(() => {
        try {
            // 변환 중에는 옵저버를 잠시 꺼서 자기 자신이 만든 DOM 변경으로
            // 다시 변환이 트리거되는 무한 루프(깜빡임)를 방지
            if (_emojiObserver) _emojiObserver.disconnect();
            twemoji.parse(document.body, {
                callback: (icon) => {
                    // 받아둔 3D 이모지만 로컬 PNG로 변환, 나머지는 그대로 둠
                    // (외부 폴백 CDN을 쓰지 않아 깜빡임/로딩 문제 없음)
                    return FLUENT3D.has(icon) ? `emoji/${icon}.png` : false;
                },
            });
        } catch (e) { /* noop */ } finally {
            if (_emojiObserver) {
                _emojiObserver.observe(document.body, { childList: true, subtree: true });
            }
        }
    }, 50);
}

// ==================== Data Store ====================

// In-memory cache
let mealsCache = {};
let cacheLoaded = false;

async function loadMealsFromDB() {
    try {
        const { data, error } = await sb.from('meals').select('*');
        if (error) throw error;
        const result = {};
        for (const row of data) {
            result[row.date_key] = {
                breakfast: row.breakfast || '',
                lunch: row.lunch || '',
                dinner: row.dinner || '',
            };
        }
        mealsCache = result;
        cacheLoaded = true;
        return result;
    } catch (err) {
        console.error('DB load error:', err);
        return mealsCache;
    }
}

function loadMeals() {
    return mealsCache;
}

async function saveMealToDB(dateKey, meals) {
    try {
        const { error } = await sb.from('meals').upsert({
            date_key: dateKey,
            breakfast: meals.breakfast || '',
            lunch: meals.lunch || '',
            dinner: meals.dinner || '',
            updated_at: new Date().toISOString(),
        }, { onConflict: 'date_key' });
        if (error) throw error;
    } catch (err) {
        console.error('DB save error:', err);
    }
}

async function saveMeals(data) {
    mealsCache = data;
    const promises = [];
    for (const [dateKey, meals] of Object.entries(data)) {
        if (meals.breakfast || meals.lunch || meals.dinner) {
            promises.push(saveMealToDB(dateKey, meals));
        }
    }
    await Promise.all(promises);
}

async function saveMoodToDB(dateKey, mood) {
    try {
        await sb.from('moods').upsert({
            date_key: dateKey,
            mood: mood,
        }, { onConflict: 'date_key' });
    } catch (err) {
        console.error('Mood save error:', err);
    }
}

async function loadMoodFromDB(dateKey) {
    try {
        const { data, error } = await sb
            .from('moods')
            .select('mood')
            .eq('date_key', dateKey)
            .maybeSingle();
        if (error || !data) return null;
        return data.mood;
    } catch { return null; }
}

function getMealKey(date) {
    const d = new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

// ==================== Calorie Database ====================
const calorieDB = {
    '쌀밥': 300, '잡곡밥': 310, '현미밥': 290, '밥': 300, '흑미밥': 300, '보리밥': 290,
    '김치찌개': 200, '된장찌개': 150, '순두부찌개': 180, '부대찌개': 400, '청국장': 200,
    '짜장면': 550, '짬뽕': 500, '볶음밥': 450, '비빔밥': 550, '카레': 500, '돈까스': 550,
    '제육볶음': 380, '불고기': 350, '갈비탕': 400, '삼겹살': 500, '소불고기': 380,
    '닭볶음탕': 350, '닭갈비': 400, '치킨': 600, '찜닭': 380,
    '고등어구이': 200, '갈치구이': 180, '생선까스': 350, '새우튀김': 300, '오징어볶음': 250,
    '계란찜': 120, '계란말이': 150, '두부조림': 130, '멸치볶음': 100, '김치': 30,
    '깍두기': 30, '나물': 50, '샐러드': 80, '과일': 80, '요거트': 100,
    '미역국': 80, '떡국': 400, '만두국': 380, '우동': 420, '라면': 500, '냉면': 450,
    '족발': 450, '보쌈': 400, '수육': 350, '떡볶이': 380, '순대': 300,
    '콩나물국': 60, '시금치나물': 40, '무생채': 30, '어묵': 120, '잡채': 200,
    '소시지': 150, '햄': 140, '스팸': 200, '피자': 600, '햄버거': 550,
    '토스트': 250, '빵': 200, '우유': 130, '주스': 100, '커피': 5, '수프': 150,
};

// 메뉴 항목에서 영양정보 파싱: { kcal, carbs, protein, fat }
function parseItemNutrition(item) {
    if (!item) return {};
    const num = (re) => { const m = item.match(re); return m ? parseInt(m[1], 10) : null; };
    return {
        kcal: num(/(\d+)\s*kcal/i),
        carbs: num(/탄[^\d]*(\d+)\s*g/),
        protein: num(/단[^\d]*(\d+)\s*g/),
        fat: num(/지[^\d]*(\d+)\s*g/),
    };
}

// 메뉴 이름만 (뒤쪽 괄호 영양정보 제거)
function itemName(item) {
    if (!item) return '';
    return item.replace(/\s*\([^)]*\)\s*$/, '').trim();
}

// 탄·단·지방 한 줄 (값이 있을 때만)
function macrosLine(item) {
    const n = parseItemNutrition(item);
    const parts = [];
    if (n.carbs != null) parts.push(`탄 ${n.carbs}g`);
    if (n.protein != null) parts.push(`단 ${n.protein}g`);
    if (n.fat != null) parts.push(`지 ${n.fat}g`);
    return parts.join(' · ');
}

// 메뉴 한 개의 칼로리 추정 (숫자 반환, 없으면 null)
function itemCalorie(item) {
    if (!item) return null;
    // AI가 붙여준 칼로리 숫자가 있으면 그걸 우선 사용
    const m = item.match(/(\d+)\s*kcal/i);
    if (m) return parseInt(m[1], 10);
    const name = itemName(item);
    for (const [food, cal] of Object.entries(calorieDB)) {
        if (name.includes(food)) return cal;
    }
    return null;
}

// 메뉴 텍스트를 "이름 (NNNkcal)" 형태로 표시 (탄/단/지는 화면에 숨김 → 패널에서만 보임)
function withCalorie(item) {
    const name = itemName(item);
    const kcalM = item.match(/(\d+)\s*kcal/i);
    if (kcalM) {
        return `${name} <span class="item-cal">(${kcalM[1]}kcal)</span>`;
    }
    const cal = itemCalorie(item);
    return cal ? `${name} <span class="item-cal">(${cal}kcal)</span>` : name;
}

function estimateCalories(menuText) {
    if (!menuText) return null;
    let total = 0;
    let found = 0;
    let missing = 0;
    const items = menuText.split('\n').map(s => s.trim()).filter(Boolean);
    for (const item of items) {
        const cal = itemCalorie(item);
        if (cal != null) {
            total += cal;
            found++;
        } else {
            missing++;
        }
    }
    if (found === 0) {
        return items.length > 0 ? `약 ${items.length * 200}kcal (추정)` : null;
    }
    // 일부만 매칭된 경우엔 못 찾은 메뉴를 1개당 200kcal로 보정
    total += missing * 200;
    return missing > 0 ? `약 ${total}kcal (추정)` : `약 ${total}kcal`;
}

// ==================== Mood Section ====================
const moodMessages = {
    happy: '오늘도 행복한 하루 보내세요! 💕',
    love: '사랑이 가득한 하루가 될 거예요 💗',
    excited: '오늘 하루 신나게 즐겨봐요! ✨',
    sleepy: '졸린 날이지만 맛있는 밥 먹으면 힘이 날 거예요 🍚',
    tired: '수고했어요, 오늘도 잘하고 있어요 🌸',
    sad: '괜찮아요, 맛있는 거 먹으면 기분이 나아질 거예요 🤗',
    angry: '심호흡하고 맛있는 거 먹어요! 화이팅 💪',
    sick: '아프면 안 돼요... 따뜻한 거 먹고 푹 쉬어요 🥣',
};

document.querySelectorAll('.mood-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.mood-btn').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        const mood = btn.dataset.mood;
        const msg = document.getElementById('moodMessage');
        msg.textContent = moodMessages[mood];
        msg.classList.add('show');
        saveMoodToDB(getMealKey(new Date()), mood);
    });
});

async function restoreMood() {
    const todayKey = getMealKey(new Date());
    const mood = await loadMoodFromDB(todayKey);
    if (mood) {
        const btn = document.querySelector(`.mood-btn[data-mood="${mood}"]`);
        if (btn) {
            btn.classList.add('selected');
            const msg = document.getElementById('moodMessage');
            msg.textContent = moodMessages[mood];
            msg.classList.add('show');
        }
    }
}

// ==================== Today's Menu ====================
let todayViewOffset = 0; // 0=오늘, +1=내일, -1=어제 ...

function todayViewDate() {
    const d = new Date();
    d.setDate(d.getDate() + todayViewOffset);
    return d;
}

function todayMenuLabelText() {
    if (todayViewOffset === 0) return '오늘의 메뉴';
    if (todayViewOffset === 1) return '내일 메뉴';
    if (todayViewOffset === -1) return '어제 메뉴';
    if (todayViewOffset === 2) return '모레 메뉴';
    const d = todayViewDate();
    return `${d.getMonth() + 1}/${d.getDate()} 메뉴`;
}

function updateTodayMenu() {
    const data = loadMeals();
    const viewDate = todayViewDate();
    const dayMeals = data[getMealKey(viewDate)];

    const labelEl = document.getElementById('todayMenuLabel');
    if (labelEl) labelEl.textContent = todayMenuLabelText();

    const types = [
        { key: 'breakfast', el: 'todayBreakfast' },
        { key: 'lunch', el: 'todayLunch' },
        { key: 'dinner', el: 'todayDinner' },
    ];

    types.forEach(({ key, el }) => {
        const container = document.getElementById(el);
        if (dayMeals && dayMeals[key]) {
            const items = dayMeals[key].split('\n').filter(Boolean);
            container.innerHTML = items.map(item =>
                `<div class="menu-item" onclick="openFoodSearch('${item.replace(/'/g, "\\'")}')">${withCalorie(item)}</div>`
            ).join('');
        } else {
            container.innerHTML = '<p class="no-meal">등록된 메뉴가 없어요</p>';
        }
    });
}

// 오늘의 메뉴 좌우 스와이프 → 전날/다음날
let _todaySwiped = false;
(function setupTodaySwipe() {
    const el = document.getElementById('todayMeals');
    if (!el) return;
    let startX = 0, startY = 0, tracking = false;
    el.addEventListener('touchstart', (e) => {
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        tracking = true;
        _todaySwiped = false;
    }, { passive: true });
    el.addEventListener('touchend', (e) => {
        if (!tracking) return;
        tracking = false;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = e.changedTouches[0].clientY - startY;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
            _todaySwiped = true; // 뒤따르는 click(상세팝업) 방지용
            todayViewOffset += (dx < 0 ? 1 : -1);
            updateTodayMenu();
            el.classList.remove('swipe-anim'); void el.offsetWidth; el.classList.add('swipe-anim');
        }
    }, { passive: true });
})();


// ==================== Register Modal ====================
const registerOverlay = document.getElementById('registerOverlay');

document.getElementById('openRegister')?.addEventListener('click', () => {
    resetRegisterModal();
    registerOverlay.classList.add('show');
});

document.getElementById('registerClose').addEventListener('click', () => {
    registerOverlay.classList.remove('show');
});

registerOverlay.addEventListener('click', e => {
    if (e.target === e.currentTarget) registerOverlay.classList.remove('show');
});

function resetRegisterModal() {
    document.getElementById('uploadPreview').style.display = 'none';
    document.getElementById('uploadArea').style.display = '';
    document.getElementById('aiLoading').style.display = 'none';
    document.getElementById('analysisArea').style.display = 'none';
    document.getElementById('manualArea').style.display = 'none';
    document.getElementById('fileInput').value = '';
    currentImageBase64 = null;

    const today = new Date();
    const dayOfWeek = today.getDay();
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((dayOfWeek + 6) % 7));
    document.getElementById('periodStart').value = getMealKey(monday);
    updatePeriodEnd();
    buildPeriodChips();
}

function updatePeriodEnd() {
    const start = document.getElementById('periodStart').value;
    if (start) {
        const end = new Date(start);
        end.setDate(end.getDate() + 6);
        document.getElementById('periodEnd').value = getMealKey(end);
    }
}

document.getElementById('periodStart').addEventListener('change', () => {
    updatePeriodEnd();
});

function buildPeriodChips() {
    const chips = document.getElementById('periodChips');
    const today = new Date();
    const currentStart = document.getElementById('periodStart').value;
    chips.innerHTML = '';

    for (let i = -1; i <= 2; i++) {
        const d = new Date(today);
        const dayOfWeek = d.getDay();
        d.setDate(d.getDate() - ((dayOfWeek + 6) % 7) + (i * 7));
        const key = getMealKey(d);
        const endD = new Date(d);
        endD.setDate(endD.getDate() + 6);
        const label = i === 0 ? '이번 주' : i === -1 ? '지난 주' : i === 1 ? '다음 주' : `${d.getMonth()+1}/${d.getDate()}~`;

        const chip = document.createElement('button');
        chip.className = `period-chip${key === currentStart ? ' active' : ''}`;
        chip.textContent = label;
        chip.addEventListener('click', () => {
            document.getElementById('periodStart').value = key;
            updatePeriodEnd();
            chips.querySelectorAll('.period-chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
        });
        chips.appendChild(chip);
    }
}

// ==================== AI Analysis ====================
const AI_PROMPT = `이 이미지는 회사 식단표입니다. 이미지에서 각 요일별 조식, 중식, 석식 메뉴를 추출해주세요.

반드시 아래 JSON 형식으로만 응답해주세요. 다른 텍스트 없이 JSON만 반환해주세요:
{
  "weekStart": "YYYY-MM-DD",
  "meals": {
    "월": {"breakfast": "메뉴1\\n메뉴2", "lunch": "메뉴1\\n메뉴2", "dinner": "메뉴1\\n메뉴2"},
    "화": {"breakfast": "...", "lunch": "...", "dinner": "..."},
    "수": {"breakfast": "...", "lunch": "...", "dinner": "..."},
    "목": {"breakfast": "...", "lunch": "...", "dinner": "..."},
    "금": {"breakfast": "...", "lunch": "...", "dinner": "..."}
  }
}

주의사항:
- weekStart는 해당 주 월요일 날짜입니다. 이미지에 날짜가 있으면 그대로 사용하고, 없으면 오늘 날짜 기준 이번 주 월요일로 설정해주세요.
- 각 메뉴 항목은 줄바꿈(\\n)으로 구분해주세요.
- 토요일/일요일이 있으면 "토", "일" 키도 추가해주세요.
- 없는 식사(조식/중식/석식)는 빈 문자열("")로 설정해주세요.`;

async function analyzeWithServer(base64Image, weekStart, draft) {
    const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: base64Image, weekStart, draft })
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || `서버 오류 (${response.status})`);
    }
    const data = await response.json();
    if (!data.result) throw new Error('AI 응답이 비어 있어요. 다시 시도해 주세요');
    return data.result;
}

function parseAIResponse(responseText) {
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('AI 응답 형식 오류 (다시 시도해 주세요)');
    try {
        return JSON.parse(jsonMatch[0]);
    } catch (e) {
        throw new Error('AI 응답이 중간에 끊겼어요. 사진을 더 선명하게/작게 해서 다시 시도해 주세요');
    }
}

function fillAnalysisForm(parsed) {
    const dayMap = { '월': 0, '화': 1, '수': 2, '목': 3, '금': 4, '토': 5, '일': 6 };
    const area = document.getElementById('analysisArea');
    area.style.display = '';

    // 사용자가 직접 고른 기간을 항상 우선. AI가 추측한 weekStart로 덮어쓰지 않음.
    updatePeriodEnd();

    buildWeekGrid('analysisWeekGrid');

    const grid = document.getElementById('analysisWeekGrid');
    if (parsed.meals) {
        for (const [dayName, meals] of Object.entries(parsed.meals)) {
            const dayIndex = dayMap[dayName];
            if (dayIndex === undefined) continue;
            for (const [type, menu] of Object.entries(meals)) {
                const ta = grid.querySelector(`textarea[data-day="${dayIndex}"][data-type="${type}"]`);
                if (ta && menu) ta.value = menu;
            }
        }
    }
}

// ==================== File Upload ====================
const uploadArea = document.getElementById('uploadArea');
const fileInput = document.getElementById('fileInput');
const uploadPreview = document.getElementById('uploadPreview');
const previewImg = document.getElementById('previewImg');
let currentImageBase64 = null;

uploadArea.addEventListener('click', () => fileInput.click());
uploadArea.addEventListener('dragover', e => {
    e.preventDefault();
    uploadArea.classList.add('dragover');
});
uploadArea.addEventListener('dragleave', () => uploadArea.classList.remove('dragover'));
uploadArea.addEventListener('drop', e => {
    e.preventDefault();
    uploadArea.classList.remove('dragover');
    if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', e => {
    if (e.target.files.length) handleFile(e.target.files[0]);
});

document.getElementById('removeImg').addEventListener('click', () => {
    uploadPreview.style.display = 'none';
    uploadArea.style.display = '';
    document.getElementById('analysisArea').style.display = 'none';
    document.getElementById('aiLoading').style.display = 'none';
    fileInput.value = '';
    currentImageBase64 = null;
});

function handleFile(file) {
    if (!file.type.startsWith('image/')) {
        showToast('이미지 파일만 업로드할 수 있어요!');
        return;
    }
    const showPreview = (dataUrl) => {
        currentImageBase64 = dataUrl;
        previewImg.src = dataUrl;
        uploadPreview.style.display = '';
        uploadArea.style.display = 'none';
    };
    const reader = new FileReader();
    reader.onload = e => {
        const original = e.target.result;
        // 큰 사진은 최대 2000px로 줄여서 전송 (용량 초과 방지 + 속도↑, 글자 선명도 유지)
        const img = new Image();
        img.onload = () => {
            try {
                const maxDim = 2000;
                let { width, height } = img;
                if (Math.max(width, height) > maxDim) {
                    const scale = maxDim / Math.max(width, height);
                    width = Math.round(width * scale);
                    height = Math.round(height * scale);
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                showPreview(canvas.toDataURL('image/jpeg', 0.9));
            } catch (err) {
                showPreview(original); // 변환 실패 시 원본 사용
            }
        };
        img.onerror = () => showPreview(original);
        img.src = original;
    };
    reader.readAsDataURL(file);
}

function setAILoadingText(t) {
    const el = document.getElementById('aiLoadingText');
    if (el) el.textContent = t;
}

// ===== 화면 꺼짐 방지 (Screen Wake Lock) =====
let _wakeLock = null;
let _wakeWanted = false;
async function acquireWakeLock() {
    _wakeWanted = true;
    try {
        if ('wakeLock' in navigator) {
            _wakeLock = await navigator.wakeLock.request('screen');
            _wakeLock.addEventListener('release', () => { _wakeLock = null; });
        }
    } catch (e) { /* 지원 안 하거나 거부됨 → 무시 */ }
}
async function releaseWakeLock() {
    _wakeWanted = false;
    try { if (_wakeLock) await _wakeLock.release(); } catch (e) { /* noop */ }
    _wakeLock = null;
}
// 분석 중 화면을 잠깐 가렸다 다시 켜면 wake lock이 풀리므로 재요청
document.addEventListener('visibilitychange', () => {
    if (_wakeWanted && !_wakeLock && document.visibilityState === 'visible') {
        acquireWakeLock();
    }
});

async function runAIAnalysis() {
    const loading = document.getElementById('aiLoading');
    loading.style.display = '';
    document.getElementById('analysisArea').style.display = 'none';
    acquireWakeLock(); // 분석 동안 화면 꺼짐 방지

    try {
        const weekStart = document.getElementById('periodStart').value;

        // 1차: 사진에서 메뉴 추출
        setAILoadingText('1차 분석 중이에요… 식단표를 또박또박 읽고 있어요 👀');
        const firstText = await analyzeWithServer(currentImageBase64, weekStart);
        const firstParsed = parseAIResponse(firstText);

        // 2차: 1차 결과를 이미지와 다시 대조해서 검증·보정
        let finalParsed = firstParsed;
        try {
            setAILoadingText('2차 검증 중이에요… 더 자세하게 한 번 더 확인하고 있어요 🔍');
            const secondText = await analyzeWithServer(currentImageBase64, weekStart, firstParsed);
            finalParsed = parseAIResponse(secondText);
        } catch (e) {
            // 검증 단계가 실패해도 1차 결과로 진행
            console.warn('2차 검증 실패, 1차 결과 사용:', e);
        }

        fillAnalysisForm(finalParsed);
        showToast('AI 분석 완료! 결과를 확인해주세요 🎉');
    } catch (err) {
        console.error('AI Analysis Error:', err);
        showToast(`분석 실패: ${err.message}`);
        showManualForm();
    } finally {
        loading.style.display = 'none';
        setAILoadingText('AI가 식단표를 분석하고 있어요...');
        releaseWakeLock(); // 분석 끝나면 화면 잠금 정상화
    }
}

function showManualForm() {
    const manualArea = document.getElementById('manualArea');
    manualArea.style.display = '';
    buildWeekGrid('weekInputGrid');
}

// ==================== Manual Input ====================
document.getElementById('manualToggle').addEventListener('click', () => {
    const manualArea = document.getElementById('manualArea');
    const isHidden = manualArea.style.display === 'none';
    manualArea.style.display = isHidden ? '' : 'none';
    document.getElementById('analysisArea').style.display = 'none';
    if (isHidden) buildWeekGrid('weekInputGrid');
});

// ==================== Submit (달력에 넣기) ====================
document.getElementById('btnSubmitMeal').addEventListener('click', async () => {
    const analysisArea = document.getElementById('analysisArea');
    const manualArea = document.getElementById('manualArea');

    if (analysisArea.style.display !== 'none') {
        await saveWeekFromGrid('analysisWeekGrid');
    } else if (manualArea.style.display !== 'none') {
        await saveWeekFromGrid('weekInputGrid');
    } else if (currentImageBase64) {
        await runAIAnalysis();
        return;
    } else {
        showToast('사진을 올리거나 직접 입력해주세요!');
        return;
    }
});

async function saveWeekFromGrid(gridId) {
    const startDate = document.getElementById('periodStart').value;
    if (!startDate) {
        showToast('기간을 선택해주세요!');
        return;
    }
    const data = loadMeals();
    const grid = document.getElementById(gridId);
    const textareas = grid.querySelectorAll('textarea');

    textareas.forEach(ta => {
        const dayOffset = parseInt(ta.dataset.day);
        const type = ta.dataset.type;
        const date = new Date(startDate);
        date.setDate(date.getDate() + dayOffset);
        const key = getMealKey(date);

        if (!data[key]) data[key] = {};
        data[key][type] = ta.value.trim();
    });

    showToast('저장 중...');
    await saveMeals(data);
    updateTodayMenu();
    renderCalendar();
    registerOverlay.classList.remove('show');
    showToast('식단이 달력에 저장되었어요! 🎉');
}

// ==================== Reset Modal ====================
const resetOverlay = document.getElementById('resetOverlay');

document.getElementById('openReset')?.addEventListener('click', () => {
    const today = new Date();
    const dayOfWeek = today.getDay();
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((dayOfWeek + 6) % 7));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    document.getElementById('resetStart').value = getMealKey(monday);
    document.getElementById('resetEnd').value = getMealKey(sunday);
    resetOverlay.classList.add('show');
});

document.getElementById('resetClose').addEventListener('click', () => {
    resetOverlay.classList.remove('show');
});

resetOverlay.addEventListener('click', e => {
    if (e.target === e.currentTarget) resetOverlay.classList.remove('show');
});

async function deleteMealsRange(startKey, endKey) {
    try {
        if (sb) {
            const { error } = await sb.from('meals').delete()
                .gte('date_key', startKey).lte('date_key', endKey);
            if (error) throw error;
        }
    } catch (err) {
        console.error('DB delete error:', err);
    }
    for (const key of Object.keys(mealsCache)) {
        if (key >= startKey && key <= endKey) delete mealsCache[key];
    }
}

async function deleteAllMeals() {
    try {
        if (sb) {
            const { error } = await sb.from('meals').delete().gte('id', 0);
            if (error) throw error;
        }
    } catch (err) {
        console.error('DB delete-all error:', err);
    }
    mealsCache = {};
}

document.getElementById('btnDeleteRange').addEventListener('click', async () => {
    const start = document.getElementById('resetStart').value;
    const end = document.getElementById('resetEnd').value;
    if (!start || !end) { showToast('기간을 선택해주세요!'); return; }
    if (start > end) { showToast('시작일이 종료일보다 늦어요!'); return; }
    if (!confirm(`${start} ~ ${end} 기간의 식단을 삭제할까요?`)) return;
    showToast('삭제 중...');
    await deleteMealsRange(start, end);
    updateTodayMenu();
    renderCalendar();
    resetOverlay.classList.remove('show');
    showToast('선택한 기간의 식단을 삭제했어요! 🗑️');
});

document.getElementById('btnDeleteAll').addEventListener('click', async () => {
    if (!confirm('정말 모든 식단을 삭제할까요? 되돌릴 수 없어요!')) return;
    showToast('삭제 중...');
    await deleteAllMeals();
    updateTodayMenu();
    renderCalendar();
    resetOverlay.classList.remove('show');
    showToast('모든 식단을 삭제했어요! 🗑️');
});

const dayNames = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'];

function buildWeekGrid(gridId) {
    const grid = document.getElementById(gridId);
    const startDate = document.getElementById('periodStart').value;
    const data = loadMeals();

    grid.innerHTML = '';
    for (let i = 0; i < 7; i++) {
        const date = new Date(startDate);
        date.setDate(date.getDate() + i);
        const key = getMealKey(date);
        const existing = data[key] || {};

        const group = document.createElement('div');
        group.className = 'day-input-group';
        group.innerHTML = `
            <h4>${dayNames[i]} (${date.getMonth() + 1}/${date.getDate()})</h4>
            <div class="meal-inputs">
                <div class="meal-input-wrap">
                    <label>🌅 조식 <span class="cal-badge" data-cal="breakfast">${estimateCalories(existing.breakfast) || ''}</span></label>
                    <textarea data-day="${i}" data-type="breakfast" placeholder="메뉴를 입력해주세요&#10;(줄바꿈으로 구분)">${existing.breakfast || ''}</textarea>
                </div>
                <div class="meal-input-wrap">
                    <label>☀️ 중식 <span class="cal-badge" data-cal="lunch">${estimateCalories(existing.lunch) || ''}</span></label>
                    <textarea data-day="${i}" data-type="lunch" placeholder="메뉴를 입력해주세요&#10;(줄바꿈으로 구분)">${existing.lunch || ''}</textarea>
                </div>
                <div class="meal-input-wrap">
                    <label>🌙 석식 <span class="cal-badge" data-cal="dinner">${estimateCalories(existing.dinner) || ''}</span></label>
                    <textarea data-day="${i}" data-type="dinner" placeholder="메뉴를 입력해주세요&#10;(줄바꿈으로 구분)">${existing.dinner || ''}</textarea>
                </div>
            </div>
        `;
        // 입력하면 칼로리 실시간 표시
        group.querySelectorAll('textarea').forEach(ta => {
            const badge = group.querySelector(`.cal-badge[data-cal="${ta.dataset.type}"]`);
            ta.addEventListener('input', () => {
                badge.textContent = estimateCalories(ta.value) || '';
            });
        });
        grid.appendChild(group);
    }
}


// ==================== Calendar ====================
let currentYear, currentMonth;

function initCalendar() {
    const now = new Date();
    currentYear = now.getFullYear();
    currentMonth = now.getMonth();
    renderCalendar();
}

function goPrevMonth() {
    currentMonth--;
    if (currentMonth < 0) { currentMonth = 11; currentYear--; }
    renderCalendar();
}
function goNextMonth() {
    currentMonth++;
    if (currentMonth > 11) { currentMonth = 0; currentYear++; }
    renderCalendar();
}
document.getElementById('prevMonth')?.addEventListener('click', goPrevMonth);
document.getElementById('nextMonth')?.addEventListener('click', goNextMonth);

// 달력 좌우 스와이프 → 이전/다음 달
let _calSwiped = false;
(function setupCalendarSwipe() {
    const el = document.getElementById('calendarGrid');
    if (!el) return;
    let startX = 0, startY = 0, tracking = false;
    el.addEventListener('touchstart', (e) => {
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        tracking = true;
        _calSwiped = false;
    }, { passive: true });
    el.addEventListener('touchend', (e) => {
        if (!tracking) return;
        tracking = false;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = e.changedTouches[0].clientY - startY;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
            _calSwiped = true; // 뒤따르는 셀 클릭 방지
            if (dx < 0) goNextMonth(); else goPrevMonth();
            el.classList.remove('swipe-anim'); void el.offsetWidth; el.classList.add('swipe-anim');
        }
    }, { passive: true });
})();

function renderCalendar() {
    document.getElementById('calendarMonth').textContent =
        `${currentYear}년 ${currentMonth + 1}월`;

    const grid = document.getElementById('calendarGrid');
    grid.innerHTML = '';

    const firstDay = new Date(currentYear, currentMonth, 1).getDay();
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const today = new Date();
    const todayKey = getMealKey(today);
    const data = loadMeals();

    for (let i = 0; i < firstDay; i++) {
        const empty = document.createElement('div');
        empty.className = 'calendar-day empty';
        grid.appendChild(empty);
    }

    for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(currentYear, currentMonth, d);
        const key = getMealKey(date);
        const dayOfWeek = date.getDay();
        const isToday = key === todayKey;
        const meals = data[key];

        const cell = document.createElement('div');
        cell.className = `calendar-day${isToday ? ' today' : ''}${dayOfWeek === 0 ? ' sun' : ''}${dayOfWeek === 6 ? ' sat' : ''}`;

        let mealsHtml = '';
        if (meals) {
            if (meals.breakfast) {
                mealsHtml += `<span class="day-meal-icon breakfast"><span class="dm-emoji">🌅</span><span class="dm-label">조식</span></span>`;
            }
            if (meals.lunch) {
                mealsHtml += `<span class="day-meal-icon lunch"><span class="dm-emoji">☀️</span><span class="dm-label">중식</span></span>`;
            }
            if (meals.dinner) {
                mealsHtml += `<span class="day-meal-icon dinner"><span class="dm-emoji">🌙</span><span class="dm-label">석식</span></span>`;
            }
        }

        cell.innerHTML = `
            <div class="day-number">${d}</div>
            <div class="day-meals">${mealsHtml}</div>
        `;

        cell.addEventListener('click', () => {
            if (_calSwiped) { _calSwiped = false; return; } // 스와이프 직후 클릭 무시
            openDayModal(date, key);
        });
        grid.appendChild(cell);
    }
}

// ==================== Day Modal ====================
let currentModalDate = null;
let currentModalKey = null;
let currentTab = 'breakfast';

function openDayModal(date, key, tab = 'breakfast') {
    currentModalDate = date;
    currentModalKey = key;
    const modal = document.getElementById('modalOverlay');
    const dateStr = `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일 ${['일','월','화','수','목','금','토'][date.getDay()]}요일`;
    document.getElementById('modalDate').textContent = dateStr;

    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    currentTab = tab;
    updateModalContent();
    modal.classList.add('show');
}

// 오늘의 메뉴 카드(조식/중식/석식) 클릭 → 해당 탭으로 상세 팝업 (보고 있는 날짜 기준)
[['breakfast-card', 'breakfast'], ['lunch-card', 'lunch'], ['dinner-card', 'dinner']].forEach(([cls, tab]) => {
    const card = document.querySelector('.' + cls);
    if (card) {
        card.style.cursor = 'pointer';
        card.addEventListener('click', () => {
            if (_todaySwiped) { _todaySwiped = false; return; } // 스와이프 직후 클릭 무시
            const d = todayViewDate();
            openDayModal(d, getMealKey(d), tab);
        });
    }
});

document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentTab = btn.dataset.tab;
        updateModalContent();
    });
});

function updateModalContent() {
    const data = loadMeals();
    const meals = data[currentModalKey];
    const list = document.getElementById('modalMealList');
    const calorieEl = document.getElementById('calorieValue');

    if (meals && meals[currentTab]) {
        const items = meals[currentTab].split('\n').filter(Boolean);
        list.innerHTML = items.map(item => {
            const macros = macrosLine(item);
            return `<div class="modal-meal-item" onclick="openFoodSearch('${item.replace(/'/g, "\\'")}')">
                <div class="mmi-text">
                    <span class="mmi-name">${withCalorie(item)}</span>
                    ${macros ? `<span class="mmi-macros">${macros}</span>` : ''}
                </div>
                <span class="search-icon">🔍</span>
            </div>`;
        }).join('');
        const cal = estimateCalories(meals[currentTab]);
        calorieEl.textContent = cal || '정보 없음';
    } else {
        list.innerHTML = '<div class="no-meal-modal">등록된 메뉴가 없어요 😢</div>';
        calorieEl.textContent = '-';
    }
}

document.getElementById('modalClose').addEventListener('click', () => {
    document.getElementById('modalOverlay').classList.remove('show');
});

document.getElementById('modalOverlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) {
        document.getElementById('modalOverlay').classList.remove('show');
    }
});

// ==================== Food Search Panel ====================
function openFoodSearch(foodName) {
    // AI가 붙여준 영양정보(칼로리·탄·단·지) 추출
    const nut = parseItemNutrition(foodName);
    // 메뉴 이름만 (괄호 영양정보 제거)
    foodName = itemName(foodName);
    const panel = document.getElementById('foodPanelOverlay');
    document.getElementById('foodName').textContent = `🍳 ${foodName}`;

    const results = document.getElementById('foodSearchResults');
    const links = document.getElementById('foodLinks');

    // 칼로리: AI값 우선, 없으면 내장 DB
    let cal = nut.kcal;
    if (cal == null) {
        for (const [food, c] of Object.entries(calorieDB)) {
            if (foodName.includes(food)) { cal = c; break; }
        }
    }
    // 탄/단/지: AI값 우선, 없으면 칼로리에서 일반 비율로 추정
    const carbs = nut.carbs != null ? nut.carbs : (cal ? Math.round(cal * 0.5 / 4) : null);
    const protein = nut.protein != null ? nut.protein : (cal ? Math.round(cal * 0.25 / 4) : null);
    const fat = nut.fat != null ? nut.fat : (cal ? Math.round(cal * 0.25 / 9) : null);
    const g = (v) => (v != null ? v + 'g' : '-');

    results.innerHTML = `
        <div class="food-info-card">
            <h4>📊 영양 정보 (1인분 추정)</h4>
            <div class="nutrition-grid">
                <div class="nutrition-item">
                    <span class="nut-icon">🔥</span>
                    <span class="nut-label">칼로리</span>
                    <span class="nut-value">${cal ? cal + 'kcal' : '검색해보세요'}</span>
                </div>
                <div class="nutrition-item">
                    <span class="nut-icon">🍚</span>
                    <span class="nut-label">탄수화물</span>
                    <span class="nut-value">${g(carbs)}</span>
                </div>
                <div class="nutrition-item">
                    <span class="nut-icon">🥩</span>
                    <span class="nut-label">단백질</span>
                    <span class="nut-value">${g(protein)}</span>
                </div>
                <div class="nutrition-item">
                    <span class="nut-icon">🧈</span>
                    <span class="nut-label">지방</span>
                    <span class="nut-value">${g(fat)}</span>
                </div>
            </div>
        </div>
    `;

    const encodedName = encodeURIComponent(foodName);
    links.innerHTML = `
        <a href="https://search.naver.com/search.naver?query=${encodedName}+레시피" target="_blank" class="food-link">
            <span class="link-icon">📗</span> 네이버에서 레시피 검색
        </a>
        <a href="https://search.naver.com/search.naver?query=${encodedName}+칼로리" target="_blank" class="food-link">
            <span class="link-icon">🔥</span> 칼로리 정보 검색
        </a>
        <a href="https://search.naver.com/search.naver?query=${encodedName}+영양성분" target="_blank" class="food-link">
            <span class="link-icon">📊</span> 영양 성분 검색
        </a>
        <a href="https://www.google.com/search?q=${encodedName}+음식&tbm=isch" target="_blank" class="food-link">
            <span class="link-icon">📷</span> 음식 사진 보기
        </a>
        <a href="https://www.youtube.com/results?search_query=${encodedName}+만들기" target="_blank" class="food-link">
            <span class="link-icon">🎬</span> 유튜브 요리 영상
        </a>
    `;

    panel.classList.add('show');
}

document.getElementById('panelClose').addEventListener('click', () => {
    document.getElementById('foodPanelOverlay').classList.remove('show');
});

document.getElementById('foodPanelOverlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) {
        document.getElementById('foodPanelOverlay').classList.remove('show');
    }
});

// ==================== Toast ====================
function showToast(message) {
    let toast = document.querySelector('.toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.className = 'toast';
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2500);
}

// ==================== Init ====================
// ==================== 입사 D-day ====================
// 그날을 D+1로 세는 경과 일수
function daysSince(y, m, d) {
    const now = new Date();
    const s = Date.UTC(y, m - 1, d);
    const n = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.floor((n - s) / 86400000) + 1;
}

function updateDday() {
    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    set('ddayFirst', `처음 만난 지 D+${daysSince(2017, 9, 16)}`);   // 2017.09.16
    set('ddayAgain', `다시 만난 지 D+${daysSince(2026, 5, 25)}`);   // 2026.05.25
    set('ddayText', `입사 D+${daysSince(2026, 5, 7)}`);             // 2026.05.07
}

// ==================== 오늘의 영어 구문 (호텔리어 표현) ====================
const ENGLISH_PHRASES = [
    { en: "How may I assist you today?", ko: "오늘 무엇을 도와드릴까요?" },
    { en: "Welcome to our hotel. May I have your name, please?", ko: "저희 호텔에 오신 것을 환영합니다. 성함을 말씀해 주시겠어요?" },
    { en: "May I have your reservation number, please?", ko: "예약 번호를 알려주시겠어요?" },
    { en: "Would you like a city view or an ocean view room?", ko: "시티뷰 객실과 오션뷰 객실 중 어느 것을 원하세요?" },
    { en: "Check-in is at 3 PM and check-out is at noon.", ko: "체크인은 오후 3시, 체크아웃은 정오입니다." },
    { en: "May I see your passport, please?", ko: "여권을 보여주시겠어요?" },
    { en: "Here is your key card. Your room is on the 7th floor.", ko: "여기 키카드입니다. 객실은 7층에 있습니다." },
    { en: "May I help you with your luggage?", ko: "짐을 들어드릴까요?" },
    { en: "Breakfast is served from 7 to 10 in the main restaurant.", ko: "조식은 메인 레스토랑에서 7시부터 10시까지 제공됩니다." },
    { en: "Is there anything else I can help you with?", ko: "그 밖에 도와드릴 일이 있을까요?" },
    { en: "I'm terribly sorry for the inconvenience.", ko: "불편을 드려 대단히 죄송합니다." },
    { en: "Let me check that for you right away.", ko: "바로 확인해 드리겠습니다." },
    { en: "Your room will be ready shortly.", ko: "객실이 곧 준비될 예정입니다." },
    { en: "Would you like a wake-up call in the morning?", ko: "아침에 모닝콜을 원하시나요?" },
    { en: "How was your stay with us?", ko: "저희 호텔에서의 숙박은 어떠셨나요?" },
    { en: "Please let me know if you need extra towels.", ko: "수건이 더 필요하시면 말씀해 주세요." },
    { en: "The Wi-Fi password is on the back of your key card.", ko: "와이파이 비밀번호는 키카드 뒷면에 있습니다." },
    { en: "May I upgrade you to a suite?", ko: "스위트룸으로 업그레이드해 드려도 될까요?" },
    { en: "Would you prefer a smoking or non-smoking room?", ko: "흡연 객실과 금연 객실 중 어느 것을 원하세요?" },
    { en: "I'll arrange a taxi for you.", ko: "택시를 준비해 드리겠습니다." },
    { en: "Enjoy your stay with us!", ko: "즐거운 시간 보내세요!" },
    { en: "Could you please fill out this form?", ko: "이 양식을 작성해 주시겠어요?" },
    { en: "How many nights will you be staying?", ko: "며칠 밤 묵으실 예정인가요?" },
    { en: "Complimentary breakfast is included in your stay.", ko: "조식이 무료로 포함되어 있습니다." },
    { en: "Allow me to show you to your room.", ko: "객실로 안내해 드리겠습니다." },
    { en: "Would you like to leave your luggage with us?", ko: "짐을 저희에게 맡기시겠어요?" },
    { en: "I'll send someone up to your room right away.", ko: "바로 객실로 직원을 보내드리겠습니다." },
    { en: "Your total comes to 150 dollars.", ko: "총 금액은 150달러입니다." },
    { en: "How would you like to pay?", ko: "어떻게 결제하시겠어요?" },
    { en: "Could I have your signature here, please?", ko: "여기에 서명해 주시겠어요?" },
    { en: "The pool is open from 6 AM to 10 PM.", ko: "수영장은 오전 6시부터 오후 10시까지 운영합니다." },
    { en: "I do apologize for the wait.", ko: "기다리게 해 드려 죄송합니다." },
    { en: "We hope to see you again soon.", ko: "다시 뵙기를 바랍니다." },
    { en: "Would you like a late check-out?", ko: "레이트 체크아웃을 원하시나요?" },
    { en: "Please don't hesitate to call the front desk.", ko: "언제든 편하게 프런트로 전화 주세요." },
    { en: "Your room has been upgraded free of charge.", ko: "객실이 무료로 업그레이드되었습니다." },
    { en: "Can I get you anything from the bar?", ko: "바에서 뭐 좀 가져다 드릴까요?" },
    { en: "Let me write that down for you.", ko: "제가 적어드리겠습니다." },
    { en: "The elevators are just around the corner.", ko: "엘리베이터는 모퉁이를 돌면 바로 있습니다." },
    { en: "Thank you for choosing our hotel.", ko: "저희 호텔을 선택해 주셔서 감사합니다." },
    { en: "Would you like help making a dinner reservation?", ko: "저녁 식사 예약을 도와드릴까요?" },
    { en: "Let me transfer you to housekeeping.", ko: "하우스키핑으로 연결해 드리겠습니다." },
    { en: "Your luggage will be sent up to your room.", ko: "짐은 객실로 올려보내 드리겠습니다." },
    { en: "Would you care for some water while you wait?", ko: "기다리시는 동안 물 한 잔 드릴까요?" },
    { en: "I'm afraid we're fully booked tonight.", ko: "죄송하지만 오늘 밤은 만실입니다." },
    { en: "May I confirm your check-out date?", ko: "체크아웃 날짜를 확인해 드릴까요?" },
    { en: "The minibar items are charged to your room.", ko: "미니바 이용 요금은 객실로 청구됩니다." },
    { en: "Please tap your key card to enter the lounge.", ko: "라운지 입장 시 키카드를 태그해 주세요." },
    { en: "Shall I call housekeeping to clean your room now?", ko: "지금 객실 청소를 요청해 드릴까요?" },
    { en: "Your reservation is confirmed for two nights.", ko: "예약이 2박으로 확정되었습니다." },
    { en: "Is this your first time staying with us?", ko: "저희 호텔은 처음이신가요?" },
    { en: "We offer a complimentary airport shuttle service.", ko: "무료 공항 셔틀 서비스를 제공합니다." },
    { en: "I'll make a note of your request for a high floor.", ko: "고층 객실 요청을 기록해 두겠습니다." },
    { en: "Would you like your receipt emailed to you?", ko: "영수증을 이메일로 보내드릴까요?" },
    { en: "Allow me to escort you to the elevator.", ko: "엘리베이터까지 안내해 드리겠습니다." },
    { en: "Breakfast can be delivered to your room.", ko: "조식을 객실로 가져다 드릴 수 있습니다." },
    { en: "Please let us know your estimated arrival time.", ko: "도착 예정 시간을 알려주세요." },
    { en: "It's been a pleasure serving you.", ko: "모시게 되어 영광이었습니다." },
    { en: "Would you like me to call a doctor?", ko: "의사를 불러드릴까요?" },

    // 인사 · 응대
    { en: "Good morning, and welcome to our hotel.", ko: "좋은 아침입니다, 저희 호텔에 오신 것을 환영합니다." },
    { en: "Good evening. How can I help you?", ko: "안녕하세요(저녁 인사). 무엇을 도와드릴까요?" },
    { en: "It's a pleasure to have you with us.", ko: "모시게 되어 기쁩니다." },
    { en: "My name is Mina, and I'll be assisting you today.", ko: "제 이름은 미나이며, 오늘 도와드리겠습니다." },
    { en: "Please, take your time.", ko: "천천히 하셔도 됩니다." },
    { en: "Of course, right away.", ko: "물론입니다, 바로 해드리겠습니다." },
    { en: "I'd be happy to help with that.", ko: "기꺼이 도와드리겠습니다." },
    { en: "Certainly, sir.", ko: "네, 알겠습니다 (남성 손님께)." },
    { en: "Certainly, ma'am.", ko: "네, 알겠습니다 (여성 손님께)." },
    { en: "One moment, please.", ko: "잠시만 기다려 주세요." },
    { en: "Thank you for your patience.", ko: "기다려 주셔서 감사합니다." },
    { en: "Is everything to your satisfaction?", ko: "모든 것이 만족스러우신가요?" },
    { en: "Please feel free to ask me anything.", ko: "무엇이든 편하게 물어보세요." },
    { en: "I'll be right with you.", ko: "곧 도와드리겠습니다." },
    { en: "How may I direct your call?", ko: "어디로 연결해 드릴까요?" },

    // 예약
    { en: "Would you like to make a reservation?", ko: "예약을 하시겠어요?" },
    { en: "For what dates would you like to book?", ko: "어떤 날짜로 예약하시겠어요?" },
    { en: "How many guests will be staying?", ko: "몇 분이 묵으실 예정인가요?" },
    { en: "Would you like a single or a double room?", ko: "싱글룸과 더블룸 중 어느 것을 원하세요?" },
    { en: "Would you prefer a twin or a king bed?", ko: "트윈 침대와 킹 침대 중 어느 것을 원하세요?" },
    { en: "I'm afraid that room type is unavailable on those dates.", ko: "죄송하지만 그 날짜엔 해당 객실이 없습니다." },
    { en: "May I suggest a deluxe room instead?", ko: "대신 디럭스룸을 추천해 드려도 될까요?" },
    { en: "The rate is 120 dollars per night, including tax.", ko: "요금은 세금 포함 1박당 120달러입니다." },
    { en: "Would you like to guarantee the booking with a credit card?", ko: "신용카드로 예약을 보증하시겠어요?" },
    { en: "Your booking reference is A-1-2-3.", ko: "예약 번호는 A123입니다." },
    { en: "May I have a phone number to confirm the reservation?", ko: "예약 확인을 위해 전화번호를 알려주시겠어요?" },
    { en: "Cancellations are free up to 24 hours before arrival.", ko: "도착 24시간 전까지는 무료 취소가 가능합니다." },
    { en: "Would you like me to email you the confirmation?", ko: "예약 확인서를 이메일로 보내드릴까요?" },
    { en: "We've upgraded your booking at no extra cost.", ko: "추가 비용 없이 예약을 업그레이드해 드렸습니다." },
    { en: "Shall I add breakfast to your reservation?", ko: "예약에 조식을 추가해 드릴까요?" },

    // 체크인
    { en: "Are you checking in today?", ko: "오늘 체크인하시나요?" },
    { en: "Do you have a reservation with us?", ko: "저희 호텔에 예약하셨나요?" },
    { en: "May I have your name and reservation number?", ko: "성함과 예약 번호를 알려주시겠어요?" },
    { en: "I have your reservation right here.", ko: "예약 확인됐습니다." },
    { en: "Could you please fill out this registration card?", ko: "이 숙박 등록 카드를 작성해 주시겠어요?" },
    { en: "I'll need a credit card for incidentals.", ko: "부대 비용을 위해 신용카드가 필요합니다." },
    { en: "We'll place a small hold on your card as a deposit.", ko: "보증금으로 카드에 소액이 임시 승인됩니다." },
    { en: "Your room number is 1208.", ko: "객실 번호는 1208호입니다." },
    { en: "Here are two key cards for your room.", ko: "객실 키카드 두 장 여기 있습니다." },
    { en: "The elevators are to your right.", ko: "엘리베이터는 오른쪽에 있습니다." },
    { en: "Your room is ready now.", ko: "객실이 지금 준비되어 있습니다." },
    { en: "I'm sorry, your room isn't quite ready yet.", ko: "죄송하지만 객실이 아직 준비되지 않았습니다." },
    { en: "We can store your bags until check-in.", ko: "체크인 전까지 짐을 보관해 드릴 수 있습니다." },
    { en: "Would you like an early check-in?", ko: "얼리 체크인을 원하시나요?" },
    { en: "Please keep your key card away from your phone.", ko: "키카드를 휴대폰과 떨어뜨려 보관해 주세요." },

    // 객실 · 부대시설 안내
    { en: "Your room comes with a complimentary minibar.", ko: "객실에는 무료 미니바가 제공됩니다." },
    { en: "There's a safe inside the closet.", ko: "옷장 안에 금고가 있습니다." },
    { en: "The air conditioning can be adjusted by the bed.", ko: "에어컨은 침대 옆에서 조절하실 수 있습니다." },
    { en: "Extra blankets are in the wardrobe.", ko: "여분의 담요는 옷장 안에 있습니다." },
    { en: "The bathroom has both a shower and a bathtub.", ko: "욕실에는 샤워기와 욕조가 모두 있습니다." },
    { en: "Towels are by the sink.", ko: "수건은 세면대 옆에 있습니다." },
    { en: "Slippers and a bathrobe are provided.", ko: "슬리퍼와 가운이 제공됩니다." },
    { en: "The TV remote is on the nightstand.", ko: "TV 리모컨은 침대 옆 탁자에 있습니다." },
    { en: "Room service is available 24 hours a day.", ko: "룸서비스는 24시간 이용 가능합니다." },
    { en: "The gym is on the second floor.", ko: "헬스장은 2층에 있습니다." },
    { en: "The swimming pool is on the rooftop.", ko: "수영장은 옥상에 있습니다." },
    { en: "The spa is open until 9 PM.", ko: "스파는 오후 9시까지 운영합니다." },
    { en: "The business center is open around the clock.", ko: "비즈니스 센터는 24시간 운영합니다." },
    { en: "There's a laundry service available.", ko: "세탁 서비스를 이용하실 수 있습니다." },
    { en: "Parking is available in the basement.", ko: "주차는 지하에서 가능합니다." },
    { en: "The Wi-Fi is free throughout the hotel.", ko: "와이파이는 호텔 전역에서 무료입니다." },
    { en: "Power outlets are located beside the desk.", ko: "콘센트는 책상 옆에 있습니다." },
    { en: "The ice machine is at the end of the hallway.", ko: "제빙기는 복도 끝에 있습니다." },
    { en: "Vending machines are on every floor.", ko: "자판기는 각 층에 있습니다." },
    { en: "Checkout is express via the TV in your room.", ko: "객실 TV로 간편 체크아웃이 가능합니다." },

    // 하우스키핑
    { en: "Would you like your room cleaned now?", ko: "지금 객실 청소를 해드릴까요?" },
    { en: "What time would you like housekeeping to come?", ko: "객실 청소를 몇 시에 해드릴까요?" },
    { en: "I'll send fresh towels right away.", ko: "새 수건을 바로 보내드리겠습니다." },
    { en: "Would you like extra pillows?", ko: "베개를 더 드릴까요?" },
    { en: "We'll have that cleaned up for you immediately.", ko: "바로 치워드리겠습니다." },
    { en: "Please hang the sign if you don't wish to be disturbed.", ko: "방해받고 싶지 않으시면 안내판을 걸어주세요." },
    { en: "Turndown service is available in the evening.", ko: "저녁에 턴다운 서비스를 제공합니다." },
    { en: "Shall I replace the bed linens?", ko: "침구를 교체해 드릴까요?" },
    { en: "We'll restock the minibar this afternoon.", ko: "오늘 오후에 미니바를 채워드리겠습니다." },
    { en: "Is there anything you'd like us to bring up?", ko: "객실로 가져다 드릴 것이 있을까요?" },

    // 룸서비스 · 식음료
    { en: "Thank you for calling room service.", ko: "룸서비스입니다, 전화 주셔서 감사합니다." },
    { en: "May I take your order?", ko: "주문 도와드릴까요?" },
    { en: "Would you like anything to drink with that?", ko: "함께 드실 음료가 필요하신가요?" },
    { en: "How would you like your steak cooked?", ko: "스테이크는 어떻게 익혀드릴까요?" },
    { en: "Your order will be up in about 30 minutes.", ko: "주문하신 음식은 약 30분 후 올라갑니다." },
    { en: "Is there anything you're allergic to?", ko: "알레르기가 있으신 음식이 있나요?" },
    { en: "A service charge will be added to your bill.", ko: "봉사료가 청구서에 추가됩니다." },
    { en: "Enjoy your meal.", ko: "맛있게 드세요." },
    { en: "Would you like a table for how many?", ko: "몇 분 자리를 준비해 드릴까요?" },
    { en: "Do you have a reservation for the restaurant?", ko: "레스토랑 예약을 하셨나요?" },
    { en: "Right this way, please.", ko: "이쪽으로 오세요." },
    { en: "May I recommend today's special?", ko: "오늘의 특선을 추천해 드릴까요?" },
    { en: "Would you like still or sparkling water?", ko: "생수와 탄산수 중 어느 것을 드릴까요?" },
    { en: "Can I start you off with a drink?", ko: "먼저 음료부터 주문하시겠어요?" },
    { en: "Are you ready to order, or do you need a few more minutes?", ko: "주문하시겠어요, 아니면 조금 더 시간이 필요하신가요?" },
    { en: "I'll be your server this evening.", ko: "오늘 저녁 서빙을 맡은 직원입니다." },
    { en: "Would you care for any dessert?", ko: "디저트는 어떠세요?" },
    { en: "Can I get you anything else?", ko: "더 필요하신 것 있으세요?" },
    { en: "I'll bring the check right over.", ko: "계산서를 바로 가져다 드리겠습니다." },
    { en: "The breakfast buffet is just through there.", ko: "조식 뷔페는 저쪽으로 가시면 됩니다." },

    // 컨시어지 · 길 안내 · 관광
    { en: "How can I make your stay more enjoyable?", ko: "어떻게 하면 더 편안히 머무시게 해드릴까요?" },
    { en: "Would you like some recommendations for dinner?", ko: "저녁 식사 장소를 추천해 드릴까요?" },
    { en: "There's a lovely restaurant just down the street.", ko: "이 길 따라 내려가면 멋진 식당이 있습니다." },
    { en: "It's about a ten-minute walk from here.", ko: "여기서 걸어서 약 10분 거리입니다." },
    { en: "Would you like me to book a table for you?", ko: "자리를 예약해 드릴까요?" },
    { en: "The nearest subway station is two blocks away.", ko: "가장 가까운 지하철역은 두 블록 거리입니다." },
    { en: "I can arrange a city tour for you.", ko: "시티 투어를 준비해 드릴 수 있습니다." },
    { en: "Here's a map of the area.", ko: "이 지역 지도입니다." },
    { en: "The museum opens at nine in the morning.", ko: "박물관은 오전 9시에 문을 엽니다." },
    { en: "Would you like tickets for the show?", ko: "공연 티켓을 원하시나요?" },
    { en: "Let me write down the address for you.", ko: "주소를 적어드리겠습니다." },
    { en: "I'd recommend visiting in the early morning to avoid crowds.", ko: "사람이 적은 이른 아침에 가시길 추천합니다." },
    { en: "The shopping district is a short taxi ride away.", ko: "쇼핑 거리는 택시로 금방 갈 수 있습니다." },
    { en: "Would you like an umbrella? It looks like rain.", ko: "우산 드릴까요? 비가 올 것 같아요." },
    { en: "Please don't hesitate to ask if you get lost.", ko: "길을 잃으시면 언제든 물어보세요." },

    // 컴플레인 · 사과
    { en: "I'm very sorry to hear that.", ko: "그런 일이 있으셨다니 정말 죄송합니다." },
    { en: "I completely understand your frustration.", ko: "불편하신 마음 충분히 이해합니다." },
    { en: "Let me look into this for you immediately.", ko: "바로 알아보겠습니다." },
    { en: "I'll have someone fix it right away.", ko: "바로 직원을 보내 고쳐드리겠습니다." },
    { en: "Please accept my sincere apologies.", ko: "진심으로 사과드립니다." },
    { en: "We'll make this right for you.", ko: "바로잡아 드리겠습니다." },
    { en: "As a gesture of goodwill, breakfast is on us.", ko: "사과의 의미로 조식을 무료로 제공해 드리겠습니다." },
    { en: "May I offer you a different room?", ko: "다른 객실을 안내해 드려도 될까요?" },
    { en: "Thank you for bringing this to our attention.", ko: "알려주셔서 감사합니다." },
    { en: "I'll speak with my manager about this.", ko: "이 부분은 매니저와 상의하겠습니다." },
    { en: "Is there anything I can do to make it up to you?", ko: "보상해 드릴 방법이 있을까요?" },
    { en: "We value your feedback greatly.", ko: "소중한 의견 감사드립니다." },
    { en: "I apologize for the noise; I'll handle it.", ko: "소음에 대해 사과드리며, 제가 처리하겠습니다." },
    { en: "Let me upgrade your room to make up for the trouble.", ko: "불편을 드린 점, 객실 업그레이드로 보상해 드리겠습니다." },
    { en: "We hope you'll give us another chance.", ko: "다시 한 번 기회를 주시길 바랍니다." },

    // 전화 · 메시지
    { en: "Thank you for calling the front desk.", ko: "프런트 데스크입니다, 전화 주셔서 감사합니다." },
    { en: "May I put you on hold for a moment?", ko: "잠시 대기시켜 드려도 될까요?" },
    { en: "I'll connect you to that room.", ko: "그 객실로 연결해 드리겠습니다." },
    { en: "I'm afraid the line is busy.", ko: "죄송하지만 통화 중입니다." },
    { en: "Would you like to leave a message?", ko: "메시지를 남기시겠어요?" },
    { en: "I'll make sure they get the message.", ko: "메시지를 꼭 전해드리겠습니다." },
    { en: "Could you spell that for me, please?", ko: "철자를 불러주시겠어요?" },
    { en: "Let me repeat that back to you.", ko: "다시 한 번 확인해 드리겠습니다." },
    { en: "May I ask who's calling?", ko: "누구신지 여쭤봐도 될까요?" },
    { en: "I'll have them call you back.", ko: "다시 전화드리도록 하겠습니다." },

    // 교통
    { en: "Would you like me to call a taxi?", ko: "택시를 불러드릴까요?" },
    { en: "The shuttle leaves every thirty minutes.", ko: "셔틀은 30분마다 출발합니다." },
    { en: "What time is your flight?", ko: "항공편이 몇 시인가요?" },
    { en: "I'd recommend leaving two hours early.", ko: "두 시간 일찍 출발하시길 권합니다." },
    { en: "The airport is about forty minutes away.", ko: "공항까지는 약 40분 거리입니다." },
    { en: "Shall I arrange airport pickup for you?", ko: "공항 픽업을 준비해 드릴까요?" },
    { en: "Your driver will meet you in the lobby.", ko: "기사님이 로비에서 기다리실 겁니다." },
    { en: "The bus stop is right outside the entrance.", ko: "버스 정류장은 입구 바로 밖에 있습니다." },
    { en: "Would you like a car for the whole day?", ko: "하루 종일 차량을 이용하시겠어요?" },
    { en: "I'll note your pickup time as 7 AM.", ko: "픽업 시간을 오전 7시로 적어두겠습니다." },

    // 결제 · 체크아웃
    { en: "Are you checking out this morning?", ko: "오늘 아침 체크아웃하시나요?" },
    { en: "How was everything during your stay?", ko: "머무시는 동안 모든 것이 괜찮으셨나요?" },
    { en: "Here is your final bill.", ko: "최종 청구서입니다." },
    { en: "Would you like to go over the charges?", ko: "청구 내역을 함께 확인하시겠어요?" },
    { en: "This charge is for the minibar.", ko: "이 항목은 미니바 이용 요금입니다." },
    { en: "Will you be paying by card or cash?", ko: "카드로 결제하시겠어요, 현금으로 하시겠어요?" },
    { en: "May I have the card you used at check-in?", ko: "체크인 때 사용하신 카드를 주시겠어요?" },
    { en: "Your card has been approved.", ko: "카드 승인되었습니다." },
    { en: "Would you like a printed or emailed receipt?", ko: "영수증을 인쇄로 드릴까요, 이메일로 드릴까요?" },
    { en: "I've removed that charge from your bill.", ko: "해당 요금을 청구서에서 제외했습니다." },
    { en: "Can I store your luggage after check-out?", ko: "체크아웃 후 짐을 보관해 드릴까요?" },
    { en: "We hope you enjoyed your stay.", ko: "즐겁게 머무셨길 바랍니다." },
    { en: "Safe travels, and please come again.", ko: "조심히 가시고, 또 방문해 주세요." },
    { en: "Would you like to leave a review of your stay?", ko: "숙박 후기를 남겨주시겠어요?" },
    { en: "Thank you for staying with us.", ko: "저희와 함께해 주셔서 감사합니다." },

    // 멤버십 · 업셀 · 특별 요청
    { en: "Are you a member of our loyalty program?", ko: "저희 멤버십 회원이신가요?" },
    { en: "Would you like to join? It's free.", ko: "가입하시겠어요? 무료입니다." },
    { en: "As a member, you get late check-out for free.", ko: "회원께는 무료 레이트 체크아웃이 제공됩니다." },
    { en: "Would you like to add a spa package?", ko: "스파 패키지를 추가하시겠어요?" },
    { en: "We have a special offer this weekend.", ko: "이번 주말 특별 할인이 있습니다." },
    { en: "May I interest you in a room with a view?", ko: "전망 좋은 객실은 어떠세요?" },
    { en: "Would you like a bottle of wine sent to your room?", ko: "객실로 와인 한 병을 보내드릴까요?" },
    { en: "We can arrange a birthday cake for the occasion.", ko: "특별한 날을 위해 생일 케이크를 준비해 드릴 수 있습니다." },
    { en: "Would you like a connecting room for your family?", ko: "가족을 위해 연결 객실을 원하시나요?" },
    { en: "I'll note that you'd like a quiet room.", ko: "조용한 객실을 원하신다고 기록해 두겠습니다." },
    { en: "Would you like a crib for the baby?", ko: "아기 침대를 준비해 드릴까요?" },
    { en: "We can accommodate a special dietary request.", ko: "특별 식단 요청을 맞춰드릴 수 있습니다." },
    { en: "Shall I arrange flowers for your room?", ko: "객실에 꽃을 준비해 드릴까요?" },
    { en: "Would you like a higher floor for a better view?", ko: "더 좋은 전망을 위해 고층을 원하시나요?" },
    { en: "We'd be glad to celebrate your anniversary with you.", ko: "기념일을 함께 축하해 드리겠습니다." },

    // 안전 · 긴급
    { en: "In case of fire, please use the stairs, not the elevator.", ko: "화재 시에는 엘리베이터 대신 계단을 이용해 주세요." },
    { en: "The emergency exit is at the end of the hall.", ko: "비상구는 복도 끝에 있습니다." },
    { en: "Please remain calm and follow the staff.", ko: "침착하게 직원의 안내를 따라주세요." },
    { en: "I'll call security right away.", ko: "바로 보안팀을 부르겠습니다." },
    { en: "Are you feeling unwell? Shall I call for help?", ko: "몸이 안 좋으신가요? 도움을 요청할까요?" },
    { en: "First aid is available at the front desk.", ko: "구급용품은 프런트에 있습니다." },
    { en: "Please don't leave valuables unattended.", ko: "귀중품을 방치하지 말아주세요." },
    { en: "The nearest hospital is five minutes away.", ko: "가장 가까운 병원은 5분 거리입니다." },
    { en: "Let me escort you to a safe area.", ko: "안전한 곳으로 안내해 드리겠습니다." },
    { en: "Is everyone in your party accounted for?", ko: "일행 분들 모두 함께 계신가요?" },

    // 작별 · 일상 표현
    { en: "Have a wonderful day.", ko: "좋은 하루 보내세요." },
    { en: "Take care, and travel safely.", ko: "몸 조심히, 안전한 여행 되세요." },
    { en: "We look forward to welcoming you back.", ko: "다시 모실 날을 기다리겠습니다." },
    { en: "It was a pleasure having you.", ko: "모시게 되어 즐거웠습니다." },
    { en: "Please come back and see us soon.", ko: "곧 다시 찾아주세요." },
    { en: "Drive safely.", ko: "안전 운전하세요." },
    { en: "Have a pleasant flight.", ko: "편안한 비행 되세요." },
    { en: "I hope the rest of your trip goes well.", ko: "남은 여행도 즐거우시길 바랍니다." },
    { en: "Don't forget your belongings.", ko: "소지품 잊지 마세요." },
    { en: "Goodbye, and thank you again.", ko: "안녕히 가세요, 다시 한 번 감사합니다." },
    { en: "Is there anything I can do before you go?", ko: "가시기 전에 도와드릴 일이 있을까요?" },
    { en: "We'll keep your luggage until you return.", ko: "돌아오실 때까지 짐을 보관해 두겠습니다." },
    { en: "Please rate us five stars if you enjoyed your stay!", ko: "즐거우셨다면 별 다섯 개 부탁드려요!" },
    { en: "Until next time.", ko: "다음에 또 뵙겠습니다." },
    { en: "Wishing you a safe journey home.", ko: "댁까지 안전히 가시길 바랍니다." },

    // 스몰토크 · 날씨
    { en: "Did you have a pleasant trip?", ko: "오시는 길은 편안하셨나요?" },
    { en: "How was your flight?", ko: "비행은 어떠셨어요?" },
    { en: "You must be tired after your long journey.", ko: "먼 길 오시느라 피곤하시겠어요." },
    { en: "The weather is lovely today, isn't it?", ko: "오늘 날씨가 참 좋죠?" },
    { en: "It's quite chilly out, so dress warmly.", ko: "밖이 꽤 쌀쌀하니 따뜻하게 입으세요." },
    { en: "Is this your first time in the city?", ko: "이 도시는 처음이신가요?" },
    { en: "I hope you enjoy your time here.", ko: "여기 계시는 동안 즐거우시길 바랍니다." },
    { en: "Are you here for business or leisure?", ko: "출장이신가요, 여행이신가요?" },
    { en: "What brings you to the city?", ko: "어떤 일로 오셨나요?" },
    { en: "Please make yourself at home.", ko: "편하게 계세요." },

    // 비즈니스 손님
    { en: "Would you like a wake-up call before your meeting?", ko: "회의 전에 모닝콜을 해드릴까요?" },
    { en: "The conference room is booked for you at 10.", ko: "회의실이 10시에 예약되어 있습니다." },
    { en: "May I arrange a printout for you?", ko: "인쇄물을 준비해 드릴까요?" },
    { en: "We can set up a projector in the meeting room.", ko: "회의실에 프로젝터를 설치해 드릴 수 있습니다." },
    { en: "Would you like coffee served during your meeting?", ko: "회의 중에 커피를 제공해 드릴까요?" },
    { en: "The express laundry will be ready by morning.", ko: "특급 세탁은 아침까지 완료됩니다." },
    { en: "Shall I press your suit for tomorrow?", ko: "내일을 위해 정장을 다려드릴까요?" },

    // 가족 · 아이
    { en: "We have a children's menu available.", ko: "어린이 메뉴가 준비되어 있습니다." },
    { en: "Would you like a high chair for your child?", ko: "아이를 위한 유아용 의자를 드릴까요?" },
    { en: "The kids' pool is on the third floor.", ko: "어린이 수영장은 3층에 있습니다." },
    { en: "We offer a babysitting service on request.", ko: "요청 시 베이비시팅 서비스를 제공합니다." },
    { en: "There's a playground behind the hotel.", ko: "호텔 뒤편에 놀이터가 있습니다." },

    // 기기 · 도움
    { en: "Let me show you how the lights work.", ko: "조명 사용법을 알려드리겠습니다." },
    { en: "The thermostat is here by the door.", ko: "온도 조절기는 문 옆에 있습니다." },
    { en: "You can stream from your phone to the TV.", ko: "휴대폰 화면을 TV로 연결하실 수 있습니다." },
    { en: "The safe code can be set by you.", ko: "금고 비밀번호는 직접 설정하실 수 있습니다." },
    { en: "Just dial zero to reach the front desk.", ko: "0번을 누르시면 프런트로 연결됩니다." },
    { en: "Press this button for room service.", ko: "이 버튼을 누르시면 룸서비스로 연결됩니다." },
    { en: "Would you like me to adjust the curtains?", ko: "커튼을 조절해 드릴까요?" },

    // 추가 응대 · 마무리
    { en: "I'll take care of that for you.", ko: "제가 처리해 드리겠습니다." },
    { en: "Consider it done.", ko: "바로 처리하겠습니다." },
    { en: "It would be my pleasure.", ko: "기꺼이 해드리겠습니다." },
    { en: "I'm sorry, I didn't catch that. Could you repeat it?", ko: "죄송해요, 잘 못 들었어요. 다시 말씀해 주시겠어요?" },
    { en: "Let me double-check that for you.", ko: "다시 한 번 확인해 드리겠습니다." },
    { en: "You're very welcome.", ko: "천만에요." },
    { en: "No trouble at all.", ko: "전혀 번거롭지 않습니다." },
    { en: "I'll be happy to arrange that.", ko: "기꺼이 준비해 드리겠습니다." },
    { en: "Please let me know if you change your mind.", ko: "마음이 바뀌시면 말씀해 주세요." },
    { en: "Is there a convenient time to call you back?", ko: "다시 연락드리기 편한 시간이 있을까요?" },
    { en: "I'll follow up with you shortly.", ko: "곧 다시 안내해 드리겠습니다." },
    { en: "Thank you for your understanding.", ko: "양해해 주셔서 감사합니다." },
    { en: "We appreciate your loyalty.", ko: "꾸준히 찾아주셔서 감사합니다." },
    { en: "Welcome back! It's great to see you again.", ko: "다시 오셨네요! 또 뵙게 되어 반갑습니다." },
    { en: "Please enjoy the rest of your evening.", ko: "남은 저녁 즐겁게 보내세요." },
];
const PHRASE_CATS = ["인사·응대","체크인","체크인","예약","체크인","체크인","체크인","인사·응대","객실·부대시설","인사·응대","컴플레인·사과","인사·응대","체크인","객실·부대시설","체크아웃·결제","하우스키핑","객실·부대시설","멤버십·업셀","예약","교통","인사·응대","체크인","예약","객실·부대시설","체크인","체크인","하우스키핑","체크아웃·결제","체크아웃·결제","체크아웃·결제","객실·부대시설","컴플레인·사과","작별","체크아웃·결제","객실·부대시설","멤버십·업셀","룸서비스·식음료","인사·응대","컨시어지·관광","작별","컨시어지·관광","하우스키핑","하우스키핑","인사·응대","예약","체크아웃·결제","객실·부대시설","객실·부대시설","하우스키핑","예약","스몰토크·날씨","교통","멤버십·업셀","체크아웃·결제","컨시어지·관광","룸서비스·식음료","예약","작별","안전·긴급","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","예약","예약","예약","예약","예약","예약","예약","예약","예약","예약","예약","예약","예약","예약","예약","체크인","체크인","체크인","체크인","체크인","체크인","체크인","체크인","체크인","체크인","체크인","체크인","체크인","체크인","체크인","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","객실·부대시설","하우스키핑","하우스키핑","하우스키핑","하우스키핑","하우스키핑","하우스키핑","하우스키핑","하우스키핑","하우스키핑","하우스키핑","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","룸서비스·식음료","컨시어지·관광","컨시어지·관광","컨시어지·관광","컨시어지·관광","컨시어지·관광","컨시어지·관광","컨시어지·관광","컨시어지·관광","컨시어지·관광","컨시어지·관광","컨시어지·관광","컨시어지·관광","컨시어지·관광","컨시어지·관광","컨시어지·관광","컴플레인·사과","컴플레인·사과","컴플레인·사과","컴플레인·사과","컴플레인·사과","컴플레인·사과","컴플레인·사과","컴플레인·사과","컴플레인·사과","컴플레인·사과","컴플레인·사과","컴플레인·사과","컴플레인·사과","컴플레인·사과","컴플레인·사과","전화·메시지","전화·메시지","전화·메시지","전화·메시지","전화·메시지","전화·메시지","전화·메시지","전화·메시지","전화·메시지","전화·메시지","교통","교통","교통","교통","교통","교통","교통","교통","교통","교통","체크아웃·결제","체크아웃·결제","체크아웃·결제","체크아웃·결제","체크아웃·결제","체크아웃·결제","체크아웃·결제","체크아웃·결제","체크아웃·결제","체크아웃·결제","체크아웃·결제","체크아웃·결제","체크아웃·결제","체크아웃·결제","체크아웃·결제","멤버십·업셀","멤버십·업셀","멤버십·업셀","멤버십·업셀","멤버십·업셀","멤버십·업셀","멤버십·업셀","멤버십·업셀","멤버십·업셀","멤버십·업셀","멤버십·업셀","멤버십·업셀","멤버십·업셀","멤버십·업셀","멤버십·업셀","안전·긴급","안전·긴급","안전·긴급","안전·긴급","안전·긴급","안전·긴급","안전·긴급","안전·긴급","안전·긴급","안전·긴급","작별","작별","작별","작별","작별","작별","작별","작별","작별","작별","작별","작별","작별","작별","작별","스몰토크·날씨","스몰토크·날씨","스몰토크·날씨","스몰토크·날씨","스몰토크·날씨","스몰토크·날씨","스몰토크·날씨","스몰토크·날씨","스몰토크·날씨","스몰토크·날씨","비즈니스","비즈니스","비즈니스","비즈니스","비즈니스","비즈니스","비즈니스","가족·아이","가족·아이","가족·아이","가족·아이","가족·아이","기기 도움","기기 도움","기기 도움","기기 도움","기기 도움","기기 도움","기기 도움","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대","인사·응대"];

// ===== 오늘 표시할 표현 (매일 자동 변경 + "한 개 더") =====
function randomEnglishIdx(exclude) {
    const ex = exclude instanceof Set ? exclude : new Set(exclude || []);
    const pool = [];
    for (let i = 0; i < ENGLISH_PHRASES.length; i++) if (!ex.has(i)) pool.push(i);
    const cand = pool.length ? pool : ENGLISH_PHRASES.map((_, i) => i);
    return cand[Math.floor(Math.random() * cand.length)];
}

// 현재 표시 중인 표현 (날짜가 바뀌면 자동으로 새 표현)
function getCurrentEnglish() {
    let cur = null;
    try { cur = JSON.parse(localStorage.getItem('englishCurrent') || 'null'); } catch (e) { /* noop */ }
    const today = getMealKey(new Date());
    if (!cur || typeof cur.idx !== 'number' || cur.date !== today) {
        cur = { idx: randomEnglishIdx(), date: today };
        localStorage.setItem('englishCurrent', JSON.stringify(cur));
    }
    return cur;
}

function updateEnglishPhrase() {
    const enEl = document.getElementById('englishEn');
    const koEl = document.getElementById('englishKo');
    if (!enEl || !koEl) return;
    const cur = getCurrentEnglish();
    const p = ENGLISH_PHRASES[cur.idx];
    enEl.textContent = `"${p.en}"`;
    koEl.textContent = p.ko;
    enEl.dataset.idx = cur.idx;
    const catEl = document.getElementById('englishCat');
    if (catEl) catEl.textContent = `(${PHRASE_CATS[cur.idx] || ''})`;
    updateScrapButton();
}

// "한 개 더" → 다른 표현으로 바꿈 (노트에는 안 들어감, 스크랩해야 들어감)
function studyMoreEnglish() {
    const cur = getCurrentEnglish();
    const next = randomEnglishIdx(new Set([cur.idx]));
    localStorage.setItem('englishCurrent', JSON.stringify({ idx: next, date: getMealKey(new Date()) }));
    updateEnglishPhrase();
}

// ===== 스크랩(표현 노트) =====
function loadScraps() {
    try { const a = JSON.parse(localStorage.getItem('englishScraps') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function saveScraps(s) { localStorage.setItem('englishScraps', JSON.stringify(s)); }

// 스크랩 버튼 상태 갱신 (현재 표현이 스크랩돼 있으면 활성 표시)
function updateScrapButton() {
    const btn = document.getElementById('scrapBtn');
    if (!btn) return;
    const cur = getCurrentEnglish();
    const scrapped = loadScraps().some(s => s.idx === cur.idx);
    btn.classList.toggle('scrapped', scrapped);
}

// 현재 표현 스크랩 토글 (누르면 추가/해제)
function scrapEnglish() {
    const cur = getCurrentEnglish();
    const scraps = loadScraps();
    const i = scraps.findIndex(s => s.idx === cur.idx);
    if (i >= 0) {
        scraps.splice(i, 1);
        saveScraps(scraps);
        showToast('스크랩을 해제했어요');
    } else {
        scraps.push({ idx: cur.idx, date: getMealKey(new Date()) });
        saveScraps(scraps);
        showToast('스크랩북에 저장했어요! 📌');
    }
    updateScrapButton();
}

// 브라우저 내장 음성: 자연스러운 영어 음성 우선 선택
function browserSpeak(text) {
    try {
        if (!('speechSynthesis' in window)) return false;
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'en-US';
        u.rate = 0.95;
        const voices = window.speechSynthesis.getVoices() || [];
        const prefer = ['Google US English', 'Samantha', 'Aria', 'Jenny', 'Ava', 'Allison', 'Microsoft Aria', 'Microsoft Jenny'];
        let v = voices.find(x => prefer.some(p => x.name.includes(p)) && /en[-_]?US/i.test(x.lang));
        if (!v) v = voices.find(x => /en[-_]?US/i.test(x.lang));
        if (v) u.voice = v;
        window.speechSynthesis.speak(u);
        return true;
    } catch (e) { return false; }
}

// 재사용 오디오 엘리먼트 (iOS 자동재생 차단 회피: 첫 제스처에서 미리 unlock)
let _ttsAudio = null;
let _ttsAudioUnlocked = false;
function ttsAudioEl() {
    if (!_ttsAudio) {
        _ttsAudio = new Audio();
        _ttsAudio.preload = 'auto';
    }
    return _ttsAudio;
}

// 표현 → 정적 mp3 파일명 키 (생성 스크립트와 동일한 해시)
function ttsKey(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h.toString(16);
}

// 서버(OpenAI) 음성 — 정적 파일이 없는 새 표현용 폴백
async function serverSpeak(text) {
    try {
        const res = await fetch('/api/tts?text=' + encodeURIComponent(text));
        if (!res.ok) return false;
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = ttsAudioEl();
        a.src = url;
        a.onended = () => URL.revokeObjectURL(url);
        await a.play();
        return true;
    } catch (e) { return false; }
}

// 발음 듣기: 미리 만들어둔 정적 mp3 재생 (영구·무료·즉시), 없으면 서버 생성으로 폴백
async function speakEnglish(text) {
    if (!text) return;
    try {
        const a = ttsAudioEl();
        a.src = 'audio/' + ttsKey(text) + '.mp3';
        a.currentTime = 0;
        await a.play();
        return;
    } catch (e) { /* 파일 없음/실패 → 폴백 */ }
    if (await serverSpeak(text)) return;
    showToast('발음을 재생하지 못했어요 😢');
}

// 첫 사용자 제스처에서 오디오/음성 엔진을 미리 풀어둠 (iOS 차단·사파리 지연 완화)
let _ttsWarmed = false;
function warmUpTTS() {
    if (_ttsWarmed) return;
    _ttsWarmed = true;
    // 무음 오디오로 audio 엘리먼트 unlock
    try {
        if (!_ttsAudioUnlocked) {
            const a = ttsAudioEl();
            a.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=';
            const p = a.play();
            if (p && p.then) p.then(() => { a.pause(); a.currentTime = 0; }).catch(() => {});
            _ttsAudioUnlocked = true;
        }
    } catch (e) { /* noop */ }
    // 브라우저 음성 엔진도 워밍업 (폴백용)
    try {
        if ('speechSynthesis' in window) {
            window.speechSynthesis.getVoices();
            const u = new SpeechSynthesisUtterance(' ');
            u.volume = 0;
            window.speechSynthesis.speak(u);
        }
    } catch (e) { /* noop */ }
}
if ('speechSynthesis' in window) {
    window.speechSynthesis.onvoiceschanged = () => { window.speechSynthesis.getVoices(); };
}
['touchstart', 'click'].forEach(ev =>
    document.addEventListener(ev, warmUpTTS, { once: true, passive: true })
);

// 표현 노트에서 한 항목 삭제
function deleteEnglishItem(pos) {
    const scraps = loadScraps();
    if (pos < 0 || pos >= scraps.length) return;
    scraps.splice(pos, 1);
    saveScraps(scraps);
    renderEnglishNote();
    updateScrapButton();
}

function renderEnglishNote() {
    const listEl = document.getElementById('englishNoteList');
    if (!listEl) return;
    const scraps = loadScraps();
    // 스크랩한 날짜를 오름차순으로 정렬해 Day 번호 부여
    // (처음 스크랩한 날=Day1, 다음에 스크랩한 날=Day2, 같은 날 스크랩은 같은 Day)
    const dates = [...new Set(scraps.map(s => s.date))].sort();
    const dayOf = {};
    dates.forEach((d, i) => { dayOf[d] = i + 1; });
    const today = getMealKey(new Date());

    let html = '';
    for (let pos = scraps.length - 1; pos >= 0; pos--) { // 최신 스크랩이 위
        const e = scraps[pos];
        const p = ENGLISH_PHRASES[e.idx];
        const isToday = e.date === today;
        html += `
            <div class="english-note-item${isToday ? ' today' : ''}">
                <div class="note-top">
                    <span class="note-day">Day ${dayOf[e.date]} (${PHRASE_CATS[e.idx] || ''})${isToday ? ' · 오늘' : ''}</span>
                    <div class="note-actions">
                        <button class="note-speak" data-text="${p.en.replace(/"/g, '&quot;')}" title="발음 듣기">🔊</button>
                        <button class="note-del" data-pos="${pos}" title="삭제">🗑️</button>
                    </div>
                </div>
                <p class="note-en">"${p.en}"</p>
                <p class="note-ko">${p.ko}</p>
            </div>`;
    }
    listEl.innerHTML = html || '<p class="weather-loading">아직 스크랩한 표현이 없어요.<br>📌 스크랩 버튼으로 마음에 드는 표현을 모아보세요!</p>';

    listEl.querySelectorAll('.note-speak').forEach(btn => {
        btn.addEventListener('click', () => speakEnglish(btn.dataset.text));
    });
    listEl.querySelectorAll('.note-del').forEach(btn => {
        btn.addEventListener('click', () => deleteEnglishItem(parseInt(btn.dataset.pos, 10)));
    });
}

function openEnglishNote() {
    const overlay = document.getElementById('englishOverlay');
    if (!overlay) return;
    renderEnglishNote();
    overlay.classList.add('show');
}

// ==================== Weather ====================
function weatherIcon(sky, pty) {
    const p = parseInt(pty, 10);
    if (p === 1) return '🌧️';
    if (p === 2) return '🌨️';
    if (p === 3) return '❄️';
    if (p === 4) return '🌦️';
    const s = parseInt(sky, 10);
    if (s === 1) return '☀️';
    if (s === 3) return '⛅';
    if (s === 4) return '☁️';
    return '🌤️';
}

function weatherDesc(sky, pty) {
    const p = parseInt(pty, 10);
    if (p === 1) return '비';
    if (p === 2) return '비/눈';
    if (p === 3) return '눈';
    if (p === 4) return '소나기';
    const s = parseInt(sky, 10);
    if (s === 1) return '맑음';
    if (s === 3) return '구름많음';
    if (s === 4) return '흐림';
    return '';
}

function renderWeather(data) {
    const wrap = document.getElementById('weatherHours');
    const nowEl = document.getElementById('weatherNow');
    if (!wrap || !data) return false;
    const hours = data.hours || [];

    // 현재 시각(KST) 기준, 지금 시각 이후 12시간만 (자정 넘어서도 이어서)
    const k = new Date(Date.now() + 9 * 3600 * 1000);
    const nowYmd = `${k.getUTCFullYear()}${String(k.getUTCMonth() + 1).padStart(2, '0')}${String(k.getUTCDate()).padStart(2, '0')}`;
    const nowKey = nowYmd + String(k.getUTCHours()).padStart(2, '0');
    const keyOf = (h) => (h.ymd || nowYmd) + h.time.slice(0, 2);
    let upcoming = hours.filter(h => keyOf(h) >= nowKey);
    if (upcoming.length === 0) upcoming = hours;
    upcoming = upcoming.slice(0, 12);
    if (upcoming.length === 0) return false;

    // 현재 요약: 네이버 현재 관측값 우선, 없으면 가장 가까운 시간
    const near = upcoming[0];
    if (nowEl) {
        const c = (data.current && data.current.temp != null) ? data.current : near;
        if (c) nowEl.textContent = `지금 ${c.icon || '🌤️'} ${c.temp}° ${c.desc || ''}`;
    }

    wrap.innerHTML = upcoming.map(h => {
        const hh = parseInt(h.time.slice(0, 2), 10);
        const precip = h.precip ? `<span class="weather-pop">💧${h.precip}</span>` : '';
        return `
            <div class="weather-card">
                <span class="weather-time">${hh}시</span>
                <span class="weather-icon">${h.icon || '🌤️'}</span>
                <span class="weather-temp">${h.temp}°</span>
                ${precip}
            </div>`;
    }).join('');
    return true;
}

async function loadWeather() {
    const wrap = document.getElementById('weatherHours');
    if (!wrap) return;

    // 1) 브라우저에 저장된 최근 날씨가 있으면 즉시 표시 (체감 속도 ↑)
    let shownFromCache = false;
    try {
        const cached = JSON.parse(localStorage.getItem('weatherCache') || 'null');
        const todayStr = (() => {
            const k = new Date(Date.now() + 9 * 3600 * 1000);
            return `${k.getUTCFullYear()}${String(k.getUTCMonth() + 1).padStart(2, '0')}${String(k.getUTCDate()).padStart(2, '0')}`;
        })();
        if (cached && cached.date === todayStr) {
            shownFromCache = renderWeather(cached);
        }
    } catch (e) { /* noop */ }

    // 2) 최신 데이터로 갱신
    try {
        const res = await fetch('/api/weather');
        if (!res.ok) {
            const e = await res.json().catch(() => ({}));
            throw new Error(e.error || `오류 (${res.status})`);
        }
        const data = await res.json();
        try { localStorage.setItem('weatherCache', JSON.stringify(data)); } catch (e) { /* noop */ }
        if (!renderWeather(data) && !shownFromCache) {
            wrap.innerHTML = '<p class="weather-loading">날씨 정보가 없어요</p>';
        }
    } catch (err) {
        console.error('날씨 로드 실패:', err);
        if (!shownFromCache) {
            wrap.innerHTML = `<p class="weather-loading">날씨를 불러오지 못했어요 😢</p>`;
        }
    }
}

// 표현 노트 버튼/모달
(function setupEnglishNote() {
    const btn = document.getElementById('openEnglishNote');
    const overlay = document.getElementById('englishOverlay');
    const close = document.getElementById('englishClose');
    const more = document.getElementById('studyMoreBtn');
    const speak = document.getElementById('englishSpeak');
    const scrap = document.getElementById('scrapBtn');
    if (scrap) scrap.addEventListener('click', scrapEnglish);
    if (more) more.addEventListener('click', studyMoreEnglish);
    if (speak) speak.addEventListener('click', () => {
        const en = document.getElementById('englishEn');
        if (en) speakEnglish(en.textContent.replace(/^"|"$/g, ''));
    });
    if (btn) btn.addEventListener('click', openEnglishNote);
    if (close) close.addEventListener('click', () => overlay.classList.remove('show'));
    if (overlay) overlay.addEventListener('click', e => { if (e.target === overlay) overlay.classList.remove('show'); });
})();

// ==================== 어진이 갤러리 ====================
let _photos = [];          // {id, image, photo_date, location, created_at, local?}
let _pendingUploads = [];  // 업로드 대기 중인 사진(dataURL) 목록
let _editingId = null;     // 편집 중인 사진 id (null이면 새 업로드)
let _actionPhotoId = null; // 길게 눌러 선택한 사진 id

// 항상 최신 날짜부터 정렬
function sortPhotos() {
    _photos.sort((a, b) => {
        const ka = a.photo_date || (a.created_at || '').slice(0, 10) || '';
        const kb = b.photo_date || (b.created_at || '').slice(0, 10) || '';
        if (ka !== kb) return ka > kb ? -1 : 1;
        return new Date(b.created_at || 0) - new Date(a.created_at || 0);
    });
}

function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 아웃라인 핀 모양 위치 아이콘 (SVG)
const LOC_ICON = '<svg class="loc-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>';

// 목록은 썸네일만 받아서 빠르게 (원본 image는 클릭할 때만 개별 로드)
async function loadPhotosFromDB() {
    if (!sb) return null;
    try {
        const { data, error } = await sb.from('photos')
            .select('id,thumb,photo_date,location,memo,created_at')
            .order('created_at', { ascending: false });
        if (error) throw error;
        return data || [];
    } catch (e) {
        // thumb 컬럼이 아직 없는 경우 등 → 기존 방식으로 폴백
        try {
            const { data, error } = await sb.from('photos').select('*').order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        } catch (e2) { console.warn('사진 DB 로드 실패:', e2); return null; }
    }
}

// 마지막 목록(썸네일)을 기기에 저장 → 다음 방문 때 즉시 표시
function loadGalleryCache() {
    try { const a = JSON.parse(localStorage.getItem('galleryCache') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function saveGalleryCache(photos) {
    try {
        // 로컬 전용 사진은 galleryPhotos에 따로 있으므로 캐시에서 제외 (중복 방지)
        const slim = photos
            .filter(p => !p.local && !String(p.id).startsWith('local-'))
            .slice(0, 60)
            .map(p => ({
                id: p.id, thumb: p.thumb || null, photo_date: p.photo_date || null,
                location: p.location || null, memo: p.memo || null, created_at: p.created_at || null,
            }));
        localStorage.setItem('galleryCache', JSON.stringify(slim));
    } catch (e) { /* 용량 초과 시 캐시 생략 */ }
}

// id 기준 중복 제거 (같은 사진이 캐시·로컬에 겹쳐 있어도 한 번만)
function dedupePhotos(arr) {
    const seen = new Set();
    return arr.filter(p => {
        const k = String(p.id);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    });
}
function loadPhotosLocal() {
    try { const a = JSON.parse(localStorage.getItem('galleryPhotos') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function savePhotosLocal(arr) {
    try { localStorage.setItem('galleryPhotos', JSON.stringify(arr)); }
    catch (e) { showToast('기기 저장공간이 부족해요 😢'); }
}

function fmtPhotoDate(iso) {
    try { const d = new Date(iso); return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`; }
    catch (e) { return ''; }
}

// 파일 → 리사이즈된 JPEG dataURL
function resizeImageFile(file, maxDim, quality) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = e => {
            const img = new Image();
            img.onload = () => {
                let { width, height } = img;
                if (Math.max(width, height) > maxDim) {
                    const s = maxDim / Math.max(width, height);
                    width = Math.round(width * s); height = Math.round(height * s);
                }
                const c = document.createElement('canvas');
                c.width = width; c.height = height;
                c.getContext('2d').drawImage(img, 0, 0, width, height);
                resolve(c.toDataURL('image/jpeg', quality));
            };
            img.onerror = reject;
            img.src = e.target.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function renderGallery() {
    const grid = document.getElementById('galleryGrid');
    if (!grid) return;
    if (!_photos.length) {
        grid.innerHTML = '<p class="gallery-empty">아직 사진이 없어요.<br>오른쪽 위 🖼️ 로 추가할 수 있어요.</p>';
        return;
    }
    grid.innerHTML = _photos.map((p, i) => {
        const dateStr = fmtPhotoDate(p.photo_date || p.created_at);
        const dateBadge = dateStr ? `<span class="gi-date-badge">${dateStr}</span>` : '';
        const hasMeta = p.location || p.memo;
        const meta = hasMeta ? `<div class="gi-meta">${p.location ? `<span class="gi-loc">${LOC_ICON} ${escapeHtml(p.location)}</span>` : ''}${p.memo ? `<span class="gi-memo">${escapeHtml(p.memo)}</span>` : ''}</div>` : '';
        const src = p.thumb || p.image || '';
        return `
        <div class="gallery-item" data-i="${i}" data-id="${p.id}">
            <img ${src ? `src="${src}"` : ''} alt="추억" loading="lazy" draggable="false">
            ${dateBadge}
            ${meta}
        </div>`;
    }).join('');

    // 썸네일이 없는 옛 사진: 원본을 뒤에서 하나씩 받아 채움 (화면은 먼저 뜸)
    backfillMissingThumbs();

    // 짧게 누르면 크게 보기 / 길게 누르면 삭제
    grid.querySelectorAll('.gallery-item').forEach(el => {
        const i = parseInt(el.dataset.i, 10);
        const id = el.dataset.id;
        let timer = null, longPressed = false, sx = 0, sy = 0;
        const start = (x, y) => {
            longPressed = false; sx = x; sy = y;
            timer = setTimeout(() => {
                longPressed = true;
                if (navigator.vibrate) navigator.vibrate(30);
                openPhotoActions(id);
            }, 550);
        };
        const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
        el.addEventListener('touchstart', e => start(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
        el.addEventListener('touchmove', e => {
            if (Math.abs(e.touches[0].clientX - sx) > 10 || Math.abs(e.touches[0].clientY - sy) > 10) cancel();
        }, { passive: true });
        el.addEventListener('touchend', cancel);
        el.addEventListener('touchcancel', cancel);
        el.addEventListener('mousedown', e => start(e.clientX, e.clientY));
        el.addEventListener('mouseup', cancel);
        el.addEventListener('mouseleave', cancel);
        el.addEventListener('contextmenu', e => e.preventDefault());
        el.addEventListener('click', () => {
            if (longPressed) { longPressed = false; return; }
            openPhotoView(_photos[i]);
        });
    });
}

// dataURL → 작은 썸네일 dataURL
function makeThumbFromDataUrl(dataUrl, maxDim, quality) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            let { width, height } = img;
            if (Math.max(width, height) > maxDim) {
                const s = maxDim / Math.max(width, height);
                width = Math.round(width * s); height = Math.round(height * s);
            }
            const c = document.createElement('canvas');
            c.width = width; c.height = height;
            c.getContext('2d').drawImage(img, 0, 0, width, height);
            resolve(c.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = dataUrl;
    });
}

// 원본 image를 DB에서 개별 로드 (필요할 때만)
async function fetchPhotoImage(id) {
    if (!sb) return null;
    try {
        const { data, error } = await sb.from('photos').select('image').eq('id', id).single();
        if (error) throw error;
        return data ? data.image : null;
    } catch (e) { return null; }
}

// 썸네일 없는 옛 사진: 원본 받아 표시하고, 썸네일 만들어 DB에 저장(다음부턴 빠름)
let _backfillRunning = false;
async function backfillMissingThumbs() {
    if (_backfillRunning) return;
    _backfillRunning = true;
    try {
        for (const p of _photos) {
            if (p.thumb || p.image || p.local) continue;
            const img = await fetchPhotoImage(p.id);
            if (!img) continue;
            p.image = img;
            const el = document.querySelector(`.gallery-item[data-id="${p.id}"] img`);
            if (el && !el.src) el.src = img;
            try {
                const thumb = await makeThumbFromDataUrl(img, 360, 0.72);
                p.thumb = thumb;
                if (el) el.src = thumb;
                if (sb) await sb.from('photos').update({ thumb }).eq('id', p.id);
            } catch (e) { /* noop */ }
        }
        saveGalleryCache(_photos);
    } finally { _backfillRunning = false; }
}

// 파일 선택 → 리사이즈 후 날짜·위치 입력 모달 띄우기
async function onGalleryFilesSelected(files) {
    const imgs = [];
    for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        try { imgs.push(await resizeImageFile(file, 1400, 0.82)); } catch (e) { /* noop */ }
    }
    if (!imgs.length) return;
    _pendingUploads = imgs;
    const ov = document.getElementById('photoUploadOverlay');
    const prev = document.getElementById('puPreview');
    const dateEl = document.getElementById('puDate');
    const locEl = document.getElementById('puLocation');
    if (prev) prev.innerHTML = imgs.map(src => `<img src="${src}">`).join('');
    if (dateEl) dateEl.value = getMealKey(new Date()); // 오늘 날짜 기본값
    if (locEl) locEl.value = '';
    const memoEl0 = document.getElementById('puMemo');
    if (memoEl0) memoEl0.value = '';
    if (ov) ov.classList.add('show');
}

// 업로드 모달을 기본(새 업로드) 상태로 되돌림
function resetUploadModal() {
    _editingId = null;
    _pendingUploads = [];
    const title = document.getElementById('puTitle');
    const submit = document.getElementById('puSubmit');
    const changeBtn = document.getElementById('puChangePhoto');
    if (title) title.textContent = '🖼️ 추억 올리기';
    if (submit) submit.textContent = '올리기';
    if (changeBtn) changeBtn.style.display = 'none';
}

// 편집 저장: 날짜·위치(+사진 교체 시 이미지)를 업데이트
async function submitEdit() {
    const ov = document.getElementById('photoUploadOverlay');
    const dateEl = document.getElementById('puDate');
    const locEl = document.getElementById('puLocation');
    const memoEl = document.getElementById('puMemo');
    const id = _editingId;
    const photo_date = dateEl ? dateEl.value : '';
    const location = locEl ? locEl.value.trim() : '';
    const memo = memoEl ? memoEl.value.trim() : '';
    const newImg = _pendingUploads[0] || null;
    if (ov) ov.classList.remove('show');
    resetUploadModal();
    const p = _photos.find(x => String(x.id) === String(id));
    if (!p) return;

    let thumb = p.thumb || null;
    if (newImg) {
        try { thumb = await makeThumbFromDataUrl(newImg, 360, 0.72); } catch (e) { /* noop */ }
    }
    // 화면 먼저 갱신
    p.photo_date = photo_date; p.location = location; p.memo = memo;
    if (newImg) { p.image = newImg; p.thumb = thumb; }
    sortPhotos(); renderGallery(); saveGalleryCache(_photos);

    // 저장
    if (String(id).startsWith('local-')) {
        const arr = loadPhotosLocal().map(x => String(x.id) === String(id)
            ? { ...x, photo_date, location, memo, ...(newImg ? { image: newImg, thumb } : {}) } : x);
        savePhotosLocal(arr);
    } else if (sb) {
        const upd = { photo_date, location, memo };
        if (newImg) { upd.image = newImg; upd.thumb = thumb; }
        try {
            let r = await sb.from('photos').update(upd).eq('id', id);
            if (r.error) {
                // memo/thumb 컬럼이 아직 없는 경우 → 있는 컬럼만으로 재시도
                delete upd.memo; delete upd.thumb;
                await sb.from('photos').update(upd).eq('id', id);
            }
        } catch (e) { /* noop */ }
    }
    showToast('수정했어요 ✏️');
}

// 모달에서 "올리기" → 날짜·위치와 함께 저장
async function submitUpload() {
    if (_editingId) return submitEdit();
    const ov = document.getElementById('photoUploadOverlay');
    const dateEl = document.getElementById('puDate');
    const locEl = document.getElementById('puLocation');
    const memoEl = document.getElementById('puMemo');
    const photo_date = dateEl ? dateEl.value : '';
    const location = locEl ? locEl.value.trim() : '';
    const memo = memoEl ? memoEl.value.trim() : '';
    const imgs = _pendingUploads; _pendingUploads = [];
    if (ov) ov.classList.remove('show');
    if (!imgs.length) return;

    let added = 0;
    for (const dataUrl of imgs) {
        showToast('사진 올리는 중...');
        let thumb = null;
        try { thumb = await makeThumbFromDataUrl(dataUrl, 360, 0.72); } catch (e) { /* noop */ }
        try {
            if (!sb) throw new Error('no sb');
            let ins = await sb.from('photos').insert({ image: dataUrl, thumb, photo_date, location, memo }).select().single();
            if (ins.error) {
                // thumb/memo 컬럼이 아직 없으면 기본 컬럼만으로 저장
                ins = await sb.from('photos').insert({ image: dataUrl, photo_date, location }).select().single();
                if (ins.error) throw ins.error;
            }
            const row = ins.data;
            if (thumb && !row.thumb) row.thumb = thumb;
            if (memo && !row.memo) row.memo = memo;
            row.image = dataUrl;
            _photos.unshift(row);
        } catch (e) {
            const local = { id: 'local-' + Date.now() + Math.random().toString(36).slice(2, 6), image: dataUrl, thumb, photo_date, location, memo, created_at: new Date().toISOString(), local: true };
            const arr = loadPhotosLocal(); arr.unshift(local); savePhotosLocal(arr);
            _photos.unshift(local);
        }
        added++;
        sortPhotos();
        renderGallery();
    }
    saveGalleryCache(_photos);
    if (added) showToast(`추억을 담았어요! 💕 (${added}장)`);
}

// 길게 누르면 뜨는 삭제/편집 메뉴
function openPhotoActions(id) {
    _actionPhotoId = id;
    const ov = document.getElementById('photoActionOverlay');
    if (ov) ov.classList.add('show');
}
function closePhotoActions() {
    _actionPhotoId = null;
    const ov = document.getElementById('photoActionOverlay');
    if (ov) ov.classList.remove('show');
}

// 편집 모달 열기 (사진·날짜·위치 수정)
function openEditPhoto(id) {
    const p = _photos.find(x => String(x.id) === String(id));
    if (!p) return;
    _editingId = id;
    _pendingUploads = []; // 사진 교체 전까지는 기존 사진 유지
    const ov = document.getElementById('photoUploadOverlay');
    const prev = document.getElementById('puPreview');
    const dateEl = document.getElementById('puDate');
    const locEl = document.getElementById('puLocation');
    const title = document.getElementById('puTitle');
    const submit = document.getElementById('puSubmit');
    const changeBtn = document.getElementById('puChangePhoto');
    if (title) title.textContent = '✏️ 추억 편집';
    if (submit) submit.textContent = '저장하기';
    if (changeBtn) changeBtn.style.display = '';
    if (prev) prev.innerHTML = `<img src="${p.thumb || p.image || ''}">`;
    if (dateEl) dateEl.value = p.photo_date || (p.created_at || '').slice(0, 10) || getMealKey(new Date());
    if (locEl) locEl.value = p.location || '';
    const memoEl = document.getElementById('puMemo');
    if (memoEl) memoEl.value = p.memo || '';
    if (ov) ov.classList.add('show');
}

async function removePhoto(id) {
    _photos = _photos.filter(p => String(p.id) !== String(id));
    if (String(id).startsWith('local-')) {
        savePhotosLocal(loadPhotosLocal().filter(p => String(p.id) !== String(id)));
    } else if (sb) {
        try { await sb.from('photos').delete().eq('id', id); } catch (e) { /* noop */ }
    }
    renderGallery();
    saveGalleryCache(_photos);
}

async function openPhotoView(photo) {
    const ov = document.getElementById('photoViewOverlay');
    const im = document.getElementById('photoViewImg');
    const meta = document.getElementById('photoViewMeta');
    if (!ov || !im) return;
    // 사진 위에 위치·날짜를 자연스럽게 표시
    if (meta) {
        const dateStr = fmtPhotoDate(photo.photo_date || photo.created_at);
        const top = [];
        if (photo.location) top.push(`<span class="pv-loc">${LOC_ICON} ${escapeHtml(photo.location)}</span>`);
        if (dateStr) top.push(`<span class="pv-date">${dateStr}</span>`);
        let html = top.length ? `<div class="pv-top">${top.join('')}</div>` : '';
        if (photo.memo) html += `<p class="pv-memo">${escapeHtml(photo.memo)}</p>`;
        meta.innerHTML = html;
        meta.style.display = html ? '' : 'none';
    }
    // 우선 썸네일이라도 바로 띄우고, 원본은 받아서 교체
    im.src = photo.image || photo.thumb || '';
    ov.classList.add('show');
    if (!photo.image && photo.id != null && !String(photo.id).startsWith('local-')) {
        const img = await fetchPhotoImage(photo.id);
        if (img) { photo.image = img; if (ov.classList.contains('show')) im.src = img; }
    }
}

// DB가 다시 살아나면, 그동안 기기에만 저장된 사진을 DB로 옮김 (한 장씩, 성공한 것만 제거)
async function migrateLocalPhotosToDB() {
    if (!sb) return;
    const local = loadPhotosLocal();
    if (!local.length) return;
    const remain = [];
    for (const p of local) {
        try {
            const row = { image: p.image, photo_date: p.photo_date || '', location: p.location || '', memo: p.memo || '' };
            if (p.thumb) row.thumb = p.thumb;
            let ins = await sb.from('photos').insert(row).select().single();
            if (ins.error) {
                delete row.thumb; delete row.memo;
                ins = await sb.from('photos').insert(row).select().single();
                if (ins.error) throw ins.error;
            }
        } catch (e) { remain.push(p); }
    }
    savePhotosLocal(remain);
    if (remain.length < local.length) {
        showToast('기기에 있던 사진을 공유 저장소로 옮겼어요 ✅');
    }
}

async function loadGallery() {
    // 1) 기기에 저장된 마지막 목록으로 즉시 표시 (중복 제거)
    const cached = loadGalleryCache();
    let local = loadPhotosLocal();
    if (cached.length || local.length) {
        _photos = dedupePhotos(cached.concat(local));
        sortPhotos();
        renderGallery();
    }
    // 2) 최신 목록으로 갱신
    let db = await loadPhotosFromDB();
    if (db !== null) {
        // DB가 살아있으면 기기에만 있던 사진을 DB로 이전 후 다시 로드
        if (local.length) {
            await migrateLocalPhotosToDB();
            local = loadPhotosLocal();
            db = await loadPhotosFromDB() || db;
        }
        _photos = dedupePhotos(db.concat(local));
        sortPhotos();
        renderGallery();
        saveGalleryCache(_photos);
    }
}

(function setupGallery() {
    const btn = document.getElementById('galleryUpload');
    const input = document.getElementById('galleryInput');
    if (btn && input) {
        btn.addEventListener('click', () => input.click());
        input.addEventListener('change', e => {
            if (e.target.files.length) onGalleryFilesSelected([...e.target.files]);
            input.value = '';
        });
    }
    // 업로드/편집 모달
    const uOv = document.getElementById('photoUploadOverlay');
    const uClose = document.getElementById('photoUploadClose');
    const uSubmit = document.getElementById('puSubmit');
    if (uClose && uOv) uClose.addEventListener('click', () => { uOv.classList.remove('show'); resetUploadModal(); });
    if (uOv) uOv.addEventListener('click', e => { if (e.target === uOv) { uOv.classList.remove('show'); resetUploadModal(); } });
    if (uSubmit) uSubmit.addEventListener('click', submitUpload);

    // 편집 모드: 사진 바꾸기
    const changeBtn = document.getElementById('puChangePhoto');
    const replaceInput = document.getElementById('puReplaceInput');
    if (changeBtn && replaceInput) {
        changeBtn.addEventListener('click', () => replaceInput.click());
        replaceInput.addEventListener('change', async e => {
            if (!e.target.files.length) return;
            try {
                const dataUrl = await resizeImageFile(e.target.files[0], 1400, 0.82);
                _pendingUploads = [dataUrl];
                const prev = document.getElementById('puPreview');
                if (prev) prev.innerHTML = `<img src="${dataUrl}">`;
            } catch (err) { showToast('사진을 불러오지 못했어요 😢'); }
            replaceInput.value = '';
        });
    }

    // 길게 누르면 뜨는 삭제/편집 메뉴
    const aOv = document.getElementById('photoActionOverlay');
    const aEdit = document.getElementById('paEdit');
    const aDel = document.getElementById('paDelete');
    const aCancel = document.getElementById('paCancel');
    if (aEdit) aEdit.addEventListener('click', () => { const id = _actionPhotoId; closePhotoActions(); if (id != null) openEditPhoto(id); });
    if (aDel) aDel.addEventListener('click', () => { const id = _actionPhotoId; closePhotoActions(); if (id != null) removePhoto(id); });
    if (aCancel) aCancel.addEventListener('click', closePhotoActions);
    if (aOv) aOv.addEventListener('click', e => { if (e.target === aOv) closePhotoActions(); });
    // 사진 크게 보기
    const vClose = document.getElementById('photoViewClose');
    const vOv = document.getElementById('photoViewOverlay');
    if (vClose && vOv) {
        vClose.addEventListener('click', () => vOv.classList.remove('show'));
        vOv.addEventListener('click', e => { if (e.target === vOv) vOv.classList.remove('show'); });
    }
})();

// 전체 화면 창이 떠 있는 동안 뒤 홈 화면이 같이 스크롤되지 않게 고정
// (모바일 브라우저는 overflow:hidden만으로는 뒤 페이지가 밀림)
let _scrollLockY = 0, _scrollLocks = 0;
function lockBodyScroll() {
    if (_scrollLocks++ > 0) return;
    _scrollLockY = window.scrollY || document.documentElement.scrollTop || 0;
    const b = document.body.style;
    b.position = 'fixed';
    b.top = -_scrollLockY + 'px';
    b.left = '0';
    b.right = '0';
    b.width = '100%';
    b.overflow = 'hidden';
}
function unlockBodyScroll() {
    if (_scrollLocks === 0 || --_scrollLocks > 0) return;
    const b = document.body.style;
    b.position = b.top = b.left = b.right = b.width = b.overflow = '';
    window.scrollTo(0, _scrollLockY);
}

// ==================== 함께 가본 곳 (네이버 지도) ====================
let _places = [];           // {id, name, address, lat, lng, photo_ids:[문자열 id]}
let _placesMap = null;
let _placeMarkers = [];
let _activePlaceId = null;   // 카드에서 보고 있는 방문(행) id — 편집/삭제 대상
let _activeGroupKey = null;  // 선택된 핀(장소 묶음)
let _placesTableOk = true;
let _naverMapReady = null;  // SDK 로드 Promise
let _placeEdit = { id: null, picked: null, photoIds: [], autoName: '' };

const HONGCHEON = { lat: 37.6971, lng: 127.8888 };
const HEART_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="#e8a0bf"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';

function normalizePlace(p) {
    let ids = p.photo_ids;
    if (typeof ids === 'string') { try { ids = JSON.parse(ids); } catch (e) { ids = []; } }
    if (!Array.isArray(ids)) ids = [];
    return { ...p, lat: Number(p.lat), lng: Number(p.lng), photo_ids: ids.map(String) };
}

async function loadPlaces() {
    if (!sb) { _placesTableOk = false; return _places; }
    try {
        const { data, error } = await sb.from('places').select('*').order('created_at', { ascending: true });
        if (error) throw error;
        _placesTableOk = true;
        _places = (data || []).map(normalizePlace);
    } catch (e) {
        console.warn('장소 로드 실패:', e);
        _placesTableOk = false;
    }
    updatePlacesCount();
    return _places;
}

// 같은 장소(같은 이름 + 가까운 좌표)를 여러 번 등록하면 한 곳으로 묶음 — visits는 등록 순서
// (같은 건물의 다른 가게는 좌표가 같을 수 있어서 이름도 같아야 묶음)
function samePlace(a, b) {
    const norm = s => String(s || '').replace(/s+/g, '').toLowerCase();
    return norm(a.name) === norm(b.name)
        && Math.abs(a.lat - b.lat) < 0.001 && Math.abs(a.lng - b.lng) < 0.001;
}
function placeGroups() {
    const near = samePlace;
    const sorted = _places.slice().sort((a, b) =>
        String(a.created_at || '').localeCompare(String(b.created_at || '')) || (a.id - b.id));
    const groups = [];
    sorted.forEach(p => {
        const g = groups.find(g => near(g.visits[0], p));
        if (g) g.visits.push(p);
        else groups.push({ key: String(p.id), visits: [p] });
    });
    groups.forEach(g => {
        const last = g.visits[g.visits.length - 1];
        g.name = last.name;
        g.address = last.address;
        g.lat = g.visits[0].lat;
        g.lng = g.visits[0].lng;
        g.photo_ids = [].concat(...g.visits.map(v => v.photo_ids));
    });
    return groups;
}
function groupOfPlace(id) {
    return placeGroups().find(g => g.visits.some(v => String(v.id) === String(id)));
}

const VISIT_ORDINALS = ['첫', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
function visitLabel(i) {
    return `${VISIT_ORDINALS[i] || (i + 1)} 번째 방문`;
}

function updatePlacesCount() {
    const el = document.getElementById('placesCount');
    const n = placeGroups().length;
    if (el) el.textContent = n ? `${n}곳` : '';
}

function photoById(id) {
    return _photos.find(p => String(p.id) === String(id));
}
function firstPlacePhotoSrc(place) {
    const ph = place.photo_ids.map(photoById).find(Boolean);
    return ph ? (ph.thumb || ph.image || '') : '';
}

function showPlacesMsg(msg) {
    const el = document.getElementById('placesMsg');
    if (!el) return;
    el.innerHTML = msg || '';
    el.style.display = msg ? '' : 'none';
}

// 네이버 지도 SDK는 지도를 처음 열 때만 불러옴 (첫 화면 속도 유지)
function loadNaverMapSDK() {
    if (window.naver && window.naver.maps && window.naver.maps.Map) return Promise.resolve(true);
    if (_naverMapReady) return _naverMapReady;
    _naverMapReady = (async () => {
        const res = await fetch('/api/naver-config');
        const cfg = res.ok ? await res.json() : {};
        if (!cfg.mapKeyId) throw new Error('NO_KEY');
        await new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId='
                + encodeURIComponent(cfg.mapKeyId) + '&submodules=geocoder';
            s.onload = () => resolve();
            s.onerror = () => reject(new Error('SDK_LOAD'));
            document.head.appendChild(s);
        });
        return true;
    })();
    _naverMapReady.catch(() => { _naverMapReady = null; });
    return _naverMapReady;
}
window.navermap_authFailure = function () {
    showPlacesMsg('네이버 지도 인증에 실패했어요.<br>NCP 콘솔에 이 사이트 주소가 등록됐는지 확인해 주세요.');
};

async function openPlaces() {
    const ov = document.getElementById('placesOverlay');
    if (!ov) return;
    if (!ov.classList.contains('show')) lockBodyScroll();
    ov.classList.add('show');
    _activePlaceId = null;
    _activeGroupKey = null;
    document.getElementById('placeCard').classList.remove('show');
    document.getElementById('placesList').classList.remove('hidden');
    showPlacesMsg('');

    // 지도 SDK와 장소 목록을 동시에 불러옴 (홈에서 미리 받아 둔 게 있으면 바로 사용)
    const sdk = loadNaverMapSDK();
    const placesReady = loadPlaces();
    if (_places.length) renderPlacesList();

    let sdkOk = true;
    try {
        await sdk;
    } catch (e) {
        sdkOk = false;
        showPlacesMsg(e.message === 'NO_KEY'
            ? '네이버 지도 키(<b>NAVER_MAP_KEY_ID</b>)가 아직 설정되지 않았어요.'
            : '네이버 지도를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
    }
    if (sdkOk) {
        initPlacesMap();
        fitPlaces();
        if (_places.length) renderPlaceMarkers();
    }

    await placesReady;
    renderPlacesList();
    if (!_placesTableOk) {
        showPlacesMsg('장소 저장용 <b>places</b> 테이블이 아직 없어요.<br>Supabase에서 SQL을 실행해 주세요.');
    }
    if (sdkOk) renderPlaceMarkers();
}

// 홈이 다 뜬 뒤 한가할 때 네이버 지도 SDK를 미리 받아 둠 → 지도 열 때 바로 뜸
function preloadNaverMap() {
    const go = () => loadNaverMapSDK().catch(() => {});
    setTimeout(() => {
        if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 4000 });
        else go();
    }, 1500);
}

function closePlaces() {
    const ov = document.getElementById('placesOverlay');
    if (ov && ov.classList.contains('show')) { ov.classList.remove('show'); unlockBodyScroll(); }
}

function initPlacesMap() {
    if (_placesMap) {
        naver.maps.Event.trigger(_placesMap, 'resize');
        return;
    }
    _placesMap = new naver.maps.Map('placesMap', {
        center: new naver.maps.LatLng(36.6, 127.7),
        zoom: 7,
        zoomControl: false,
        mapDataControl: false,
        scaleControl: false,
    });
    naver.maps.Event.addListener(_placesMap, 'click', hidePlaceCard);
}

function markerHtml(group, active) {
    const src = firstPlacePhotoSrc(group);
    const inner = src ? `<img src="${src}" alt="">` : HEART_SVG;
    return `<div class="place-marker${active ? ' active' : ''}"><div class="pm-bubble">${inner}</div><div class="pm-tail"></div></div>`;
}

// 장소 묶음당 핀 하나. 선택 상태만 바뀔 땐 아이콘만 교체 (전체 재생성 X → 깜빡임 없음)
function renderPlaceMarkers() {
    if (!_placesMap) return;
    _placeMarkers.forEach(m => m.marker.setMap(null));
    _placeMarkers = placeGroups().map(g => {
        const marker = new naver.maps.Marker({
            position: new naver.maps.LatLng(g.lat, g.lng),
            map: _placesMap,
            icon: { content: markerHtml(g, false), anchor: new naver.maps.Point(21, 52) },
            zIndex: 1,
        });
        naver.maps.Event.addListener(marker, 'click', () => showPlaceCard(g.key));
        return { key: g.key, group: g, marker };
    });
    updateMarkerActive();
}
function updateMarkerActive() {
    _placeMarkers.forEach(m => {
        const active = m.key === _activeGroupKey;
        m.marker.setIcon({ content: markerHtml(m.group, active), anchor: new naver.maps.Point(21, 52) });
        m.marker.setZIndex(active ? 100 : 1);
    });
}

function fitPlaces() {
    if (!_placesMap) return;
    // 기본 화면: 남한 전체가 화면 폭에 꽉 차게
    _placesMap.setCenter(new naver.maps.LatLng(36.6, 127.7));
    _placesMap.setZoom(7);
}

// 핀 위치로 부드럽게 확대 — 아래 카드에 가리지 않게 핀을 화면 위쪽으로 살짝 올림
function flyToPlace(lat, lng) {
    if (!_placesMap) return;
    const zoom = Math.max(_placesMap.getZoom(), 15);
    const card = document.getElementById('placeCard');
    const offsetPx = Math.min((card ? card.offsetHeight : 0) / 2, 160);
    const degPerPx = 360 / (256 * Math.pow(2, zoom)) * Math.cos(lat * Math.PI / 180);
    const target = new naver.maps.LatLng(lat - offsetPx * degPerPx, lng);
    _placesMap.morph(target, zoom, { duration: 700, easing: 'easeOutCubic' });
}

function showPlaceCard(key, opts) {
    const groups = placeGroups();
    const g = groups.find(x => x.key === String(key)) || groupOfPlace(key);
    if (!g) return;
    _activeGroupKey = g.key;
    document.getElementById('pcName').textContent = g.name;
    document.getElementById('pcAddr').textContent = g.address || '';

    // 방문마다 한 슬라이드 — 옆으로 넘기면 다음 방문, 오른쪽 위에 "N 번째 방문" 표시
    const wrap = document.getElementById('pcPhotos');
    wrap.innerHTML = g.visits.map((v, i) => {
        const photos = v.photo_ids.map(photoById).filter(Boolean);
        const tiles = photos.length
            ? photos.map(ph => `<img src="${ph.thumb || ph.image || ''}" data-id="${ph.id}" alt="" loading="lazy">`).join('')
            : '<div class="pc-nophoto">사진 없음</div>';
        return `<div class="pc-visit" data-i="${i}">${tiles}</div>`;
    }).join('');
    wrap.querySelectorAll('img').forEach(img => {
        img.addEventListener('click', () => { const ph = photoById(img.dataset.id); if (ph) openPhotoView(ph); });
    });
    wrap._visits = g.visits;
    wrap.scrollLeft = 0;

    const startIdx = opts && opts.visitId != null
        ? Math.max(0, g.visits.findIndex(v => String(v.id) === String(opts.visitId)))
        : 0;
    setActiveVisit(startIdx);
    document.getElementById('placeCard').classList.add('show');
    requestAnimationFrame(() => { wrap.scrollLeft = startIdx * wrap.clientWidth; });

    document.getElementById('placeCard').classList.add('show');
    document.getElementById('placesList').classList.add('hidden');
    updateMarkerActive();
    requestAnimationFrame(() => flyToPlace(g.lat, g.lng));
}

function setActiveVisit(i) {
    const wrap = document.getElementById('pcPhotos');
    const visits = wrap._visits || [];
    const v = visits[i];
    if (!v) return;
    _activePlaceId = v.id;
    const label = document.getElementById('pcVisit');
    label.textContent = visitLabel(i);
    label.style.display = visits.length > 1 ? '' : 'none';
    document.getElementById('pcPrev').classList.toggle('show', i > 0);
    document.getElementById('pcNext').classList.toggle('show', i < visits.length - 1);
}

// 방문 슬라이드 이동
function goVisit(delta) {
    const wrap = document.getElementById('pcPhotos');
    const n = (wrap._visits || []).length;
    const cur = Math.round(wrap.scrollLeft / wrap.clientWidth);
    const next = Math.max(0, Math.min(n - 1, cur + delta));
    const left = next * wrap.clientWidth;
    wrap.scrollTo({ left, behavior: 'smooth' });
    // 부드러운 스크롤이 씹히는 브라우저 대비
    setTimeout(() => { if (Math.abs(wrap.scrollLeft - left) > 2) wrap.scrollLeft = left; }, 600);
}

function onCardPhotosScroll() {
    const wrap = document.getElementById('pcPhotos');
    const n = (wrap._visits || []).length;
    if (n < 2 || !wrap.clientWidth) return;
    const idx = Math.max(0, Math.min(n - 1, Math.round(wrap.scrollLeft / wrap.clientWidth)));
    if (String(wrap._visits[idx].id) !== String(_activePlaceId)) setActiveVisit(idx);
}

function hidePlaceCard() {
    const card = document.getElementById('placeCard');
    if (!card || !card.classList.contains('show')) return;
    card.classList.remove('show');
    document.getElementById('placesList').classList.remove('hidden');
    _activePlaceId = null;
    _activeGroupKey = null;
    updateMarkerActive();
}

function renderPlacesList() {
    const el = document.getElementById('placesList');
    if (!el) return;
    const groups = placeGroups();
    if (!groups.length) {
        el.innerHTML = '<p class="pl-empty">아직 등록한 장소가 없어요. 오른쪽 위 <b>+ 추가</b>로 시작해 보세요.</p>';
        return;
    }
    el.innerHTML = groups.slice().reverse().map(g => {
        const src = firstPlacePhotoSrc(g);
        const icon = src ? `<img src="${src}" alt="">` : `<span class="pl-dot">${HEART_SVG}</span>`;
        const cnt = g.visits.length > 1 ? `<span class="pl-cnt">${g.visits.length}</span>` : '';
        return `<button class="pl-chip" data-key="${g.key}">${icon}<span class="pl-name">${escapeHtml(g.name)}</span>${cnt}</button>`;
    }).join('');
    el.querySelectorAll('.pl-chip').forEach(b => b.addEventListener('click', () => showPlaceCard(b.dataset.key)));
}

// ----- 추가/편집 -----
function openPlaceEdit(id) {
    const p = id != null ? _places.find(x => String(x.id) === String(id)) : null;
    _placeEdit = {
        id: p ? p.id : null,
        picked: p ? { name: p.name, address: p.address, lat: p.lat, lng: p.lng } : null,
        photoIds: p ? p.photo_ids.slice() : [],
        autoName: '',
    };
    document.getElementById('peTitle').textContent = p ? '✏️ 장소 편집' : '📍 장소 추가';
    document.getElementById('peQuery').value = '';
    document.getElementById('peResults').innerHTML = '';
    document.getElementById('peName').value = p ? p.name : '';
    renderPickedPlace();
    renderPhotoPicker();
    document.getElementById('placeEditOverlay').classList.add('show');
}

function closePlaceEdit() {
    document.getElementById('placeEditOverlay').classList.remove('show');
}

function renderPickedPlace() {
    const el = document.getElementById('peSelected');
    const pk = _placeEdit.picked;
    if (!pk) { el.style.display = 'none'; el.innerHTML = ''; return; }
    el.style.display = '';
    el.innerHTML = `<span class="pe-sel-check">✓</span><div><b>${escapeHtml(pk.name)}</b><small>${escapeHtml(pk.address || '')}</small></div>`;
    renderVisitNotice();
}

// 이미 같은 장소 기록이 있으면 "N 번째 방문이에요!" 안내
function renderVisitNotice() {
    const el = document.getElementById('peVisitNote');
    const pk = _placeEdit.picked;
    if (!el) return;
    if (!pk) { el.style.display = 'none'; return; }
    const name = document.getElementById('peName').value.trim() || pk.name;
    const me = { name, lat: pk.lat, lng: pk.lng };
    const isEdit = _placeEdit.id != null;
    const editing = isEdit ? _places.find(p => String(p.id) === String(_placeEdit.id)) : null;
    const prev = _places.filter(p => String(p.id) !== String(_placeEdit.id) && samePlace(p, me)
        && (!editing || String(p.created_at || '') < String(editing.created_at || '')));
    const others = _places.filter(p => String(p.id) !== String(_placeEdit.id) && samePlace(p, me)).length;
    if (!others) { el.style.display = 'none'; return; }
    el.textContent = `💕 ${visitLabel(prev.length)}이에요!`;
    el.style.display = '';
}

async function searchLocalPlaces(q) {
    try {
        const res = await fetch('/api/place-search?q=' + encodeURIComponent(q));
        const j = await res.json().catch(() => ({}));
        if (!res.ok) return { items: [], error: j.error || '검색에 실패했어요' };
        return { items: j.items || [], error: null };
    } catch (e) {
        return { items: [], error: '검색에 실패했어요' };
    }
}

// 도로명/지번 주소 검색 (네이버 지도 SDK 지오코더)
function searchGeocode(q) {
    return new Promise(resolve => {
        try {
            if (!(window.naver && naver.maps && naver.maps.Service && naver.maps.Service.geocode)) return resolve([]);
            naver.maps.Service.geocode({ query: q }, (status, response) => {
                if (status !== naver.maps.Service.Status.OK) return resolve([]);
                const addrs = (response && response.v2 && response.v2.addresses) || [];
                resolve(addrs.slice(0, 3).map(a => ({
                    name: a.roadAddress || a.jibunAddress,
                    category: '주소',
                    address: a.roadAddress || a.jibunAddress,
                    lat: Number(a.y),
                    lng: Number(a.x),
                })));
            });
        } catch (e) { resolve([]); }
    });
}

async function searchPlaces() {
    const q = document.getElementById('peQuery').value.trim();
    const box = document.getElementById('peResults');
    if (!q) { showToast('검색어를 입력해 주세요'); return; }
    box.innerHTML = '<p class="pe-hint">검색 중…</p>';
    const [local, geo] = await Promise.all([searchLocalPlaces(q), searchGeocode(q)]);
    const near = (a, b) => Math.abs(a.lat - b.lat) < 0.0003 && Math.abs(a.lng - b.lng) < 0.0003;
    const results = local.items.concat(geo.filter(g => !local.items.some(l => near(l, g))));
    if (!results.length) {
        box.innerHTML = `<p class="pe-hint">${escapeHtml(local.error || '검색 결과가 없어요. 다른 이름이나 주소로 검색해 보세요.')}</p>`;
        return;
    }
    box.innerHTML = results.map((r, i) => `
        <button class="pe-result" data-i="${i}">
            <b>${escapeHtml(r.name)}</b>
            ${r.category ? `<em>${escapeHtml(r.category)}</em>` : ''}
            <small>${r.address && r.address !== r.name ? escapeHtml(r.address) : ''}</small>
        </button>`).join('');
    box.querySelectorAll('.pe-result').forEach(b => b.addEventListener('click', () => {
        const r = results[parseInt(b.dataset.i, 10)];
        _placeEdit.picked = { name: r.name, address: r.address, lat: r.lat, lng: r.lng };
        const nameEl = document.getElementById('peName');
        // 이름칸이 비어 있거나 자동으로 채운 값이면 선택한 장소 이름으로
        if (!nameEl.value.trim() || nameEl.value === _placeEdit.autoName) {
            nameEl.value = r.name;
            _placeEdit.autoName = r.name;
        }
        box.innerHTML = '';
        renderPickedPlace();
    }));
}

function renderPhotoPicker() {
    const box = document.getElementById('pePhotos');
    const usable = _photos.filter(p => !p.local && !String(p.id).startsWith('local-'));
    if (!usable.length) {
        box.innerHTML = '<p class="pe-hint">어진이 갤러리에 올린 사진이 없어요.</p>';
        updatePlacePhotoCount();
        return;
    }
    box.innerHTML = usable.map(p => {
        const on = _placeEdit.photoIds.includes(String(p.id));
        return `<button class="pe-photo${on ? ' on' : ''}" data-id="${p.id}">
            <img src="${p.thumb || p.image || ''}" alt="" loading="lazy">
            <span class="pe-check">✓</span>
            ${p.location ? `<em>${escapeHtml(p.location)}</em>` : ''}
        </button>`;
    }).join('');
    box.querySelectorAll('.pe-photo').forEach(b => b.addEventListener('click', () => {
        const id = String(b.dataset.id);
        const i = _placeEdit.photoIds.indexOf(id);
        if (i >= 0) _placeEdit.photoIds.splice(i, 1); else _placeEdit.photoIds.push(id);
        b.classList.toggle('on');
        updatePlacePhotoCount();
    }));
    updatePlacePhotoCount();
}

function updatePlacePhotoCount() {
    const el = document.getElementById('pePhotoCount');
    if (el) el.textContent = _placeEdit.photoIds.length ? `(${_placeEdit.photoIds.length}장)` : '';
}

async function savePlace() {
    const pk = _placeEdit.picked;
    if (!pk) { showToast('먼저 장소를 검색해서 선택해 주세요'); return; }
    if (!sb) { showToast('저장소에 연결할 수 없어요'); return; }
    const name = document.getElementById('peName').value.trim() || pk.name;
    const row = {
        name,
        address: pk.address || '',
        lat: pk.lat,
        lng: pk.lng,
        photo_ids: _placeEdit.photoIds.map(Number).filter(n => isFinite(n)),
    };
    const isEdit = _placeEdit.id != null;
    const btn = document.getElementById('peSave');
    btn.disabled = true;
    try {
        const q = isEdit
            ? sb.from('places').update(row).eq('id', _placeEdit.id)
            : sb.from('places').insert(row);
        const { data, error } = await q.select().single();
        if (error) throw error;
        const saved = normalizePlace(data);
        if (isEdit) _places = _places.map(p => String(p.id) === String(saved.id) ? saved : p);
        else _places.push(saved);
        closePlaceEdit();
        updatePlacesCount();
        renderPlacesList();
        renderPlaceMarkers();
        showToast(isEdit ? '장소를 수정했어요 ✏️' : '장소를 추가했어요 📍');
        if (_placesMap) showPlaceCard(saved.id, { visitId: saved.id });
    } catch (e) {
        console.warn('장소 저장 실패:', e);
        showToast(_placesTableOk ? '저장에 실패했어요 😢' : 'places 테이블을 먼저 만들어 주세요');
    } finally {
        btn.disabled = false;
    }
}

async function deletePlace(id) {
    const p = _places.find(x => String(x.id) === String(id));
    if (!p || !sb) return;
    const g = groupOfPlace(id);
    const many = g && g.visits.length > 1;
    const what = many ? `'${p.name}' ${visitLabel(g.visits.findIndex(v => String(v.id) === String(id)))} 기록을` : `'${p.name}'을(를) 지도에서`;
    if (!confirm(`${what} 삭제할까요?`)) return;
    try {
        const { error } = await sb.from('places').delete().eq('id', id);
        if (error) throw error;
        _places = _places.filter(x => String(x.id) !== String(id));
        renderPlaceMarkers();
        const rest = many ? placeGroups().find(x => x.visits.some(v => g.visits.some(o => String(o.id) === String(v.id)))) : null;
        if (rest) showPlaceCard(rest.key); else hidePlaceCard();
        renderPlacesList();
        updatePlacesCount();
        showToast('삭제했어요');
    } catch (e) {
        showToast('삭제에 실패했어요 😢');
    }
}

(function setupPlaces() {
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    on('openPlaces', 'click', openPlaces);
    on('placesClose', 'click', closePlaces);
    on('placeAddBtn', 'click', () => openPlaceEdit(null));
    on('pcClose', 'click', hidePlaceCard);
    on('pcEdit', 'click', () => { if (_activePlaceId != null) openPlaceEdit(_activePlaceId); });
    on('pcDelete', 'click', () => { if (_activePlaceId != null) deletePlace(_activePlaceId); });
    on('placeEditClose', 'click', closePlaceEdit);
    on('peSearchBtn', 'click', searchPlaces);
    on('peQuery', 'keydown', e => { if (e.key === 'Enter') { e.preventDefault(); searchPlaces(); } });
    on('peSave', 'click', savePlace);
    on('peName', 'input', renderVisitNotice);
    on('pcPhotos', 'scroll', onCardPhotosScroll);
    on('pcPrev', 'click', () => goVisit(-1));
    on('pcNext', 'click', () => goVisit(1));
    const eo = document.getElementById('placeEditOverlay');
    if (eo) eo.addEventListener('click', e => { if (e.target === eo) closePlaceEdit(); });
})();

// ==================== 함께 본 영화 (포스터 모음) ====================
let _movies = [];
let _moviesLoaded = false;
let _movieActionId = null;
let _movieEdit = { id: null, poster: null, thumb: null };

function movieDate(m) {
    if (m.watch_date) return String(m.watch_date).slice(0, 10);
    const d = new Date(m.created_at);
    return isNaN(d) ? '' : getMealKey(d);
}
function sortMovies() {
    _movies.sort((a, b) => movieDate(b).localeCompare(movieDate(a))
        || String(b.created_at || '').localeCompare(String(a.created_at || '')));
}
function updateMoviesCount() {
    const el = document.getElementById('moviesCount');
    if (el) el.textContent = _movies.length ? `${_movies.length}편` : '';
}

// 목록은 작은 포스터(thumb)만 받고, 크게 볼 때 원본을 따로 받음
async function loadMovies() {
    if (!sb) return _movies;
    try {
        const { data, error } = await sb.from('movies')
            .select('id,title,thumb,watch_date,created_at')
            .order('created_at', { ascending: false });
        if (error) throw error;
        _movies = data || [];
        sortMovies();
        _moviesLoaded = true;
        updateMoviesCount();
    } catch (e) {
        console.warn('영화 로드 실패:', e);
        _moviesLoaded = false;
    }
    return _movies;
}

// 짧게 누르기 / 길게 누르기(550ms) 구분
function bindPress(el, onLong, onClick) {
    let timer = null, longPressed = false, sx = 0, sy = 0;
    const start = (x, y) => {
        longPressed = false; sx = x; sy = y;
        timer = setTimeout(() => {
            timer = null;
            longPressed = true;
            if (navigator.vibrate) navigator.vibrate(30);
            onLong();
        }, 550);
    };
    const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
    el.addEventListener('touchstart', e => start(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
    el.addEventListener('touchmove', e => {
        if (Math.abs(e.touches[0].clientX - sx) > 10 || Math.abs(e.touches[0].clientY - sy) > 10) cancel();
    }, { passive: true });
    el.addEventListener('touchend', cancel);
    el.addEventListener('touchcancel', cancel);
    el.addEventListener('mousedown', e => start(e.clientX, e.clientY));
    el.addEventListener('mouseup', cancel);
    el.addEventListener('mouseleave', cancel);
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('click', () => {
        if (longPressed) { longPressed = false; return; }
        onClick();
    });
}

function renderMovies() {
    const list = document.getElementById('moviesList');
    if (!list) return;
    if (!_moviesLoaded && !_movies.length) {
        list.innerHTML = '<p class="poems-empty">영화를 불러오지 못했어요.<br>Supabase에 <b>movies</b> 테이블이 있는지 확인해 주세요.</p>';
        return;
    }
    if (!_movies.length) {
        list.innerHTML = '<p class="poems-empty">아직 담긴 영화가 없어요.<br>오른쪽 위 <b>+</b>로 포스터를 넣어 보세요.</p>';
        return;
    }
    list.innerHTML = '<div class="movie-grid">' + _movies.map(m => `
        <button class="movie-tile" data-id="${m.id}">
            <span class="mt-poster">${m.thumb ? `<img src="${m.thumb}" alt="" loading="lazy">` : '<span class="mt-noposter">🎬</span>'}</span>
            ${m.title ? `<span class="mt-title">${escapeHtml(m.title)}</span>` : ''}
            <span class="mt-date">${movieDate(m).replace(/-/g, '.')}</span>
        </button>`).join('') + '</div>';
    list.querySelectorAll('.movie-tile').forEach(el => {
        const id = el.dataset.id;
        bindPress(el, () => openMovieActions(id), () => openMovieView(id));
    });
}

async function openMovies() {
    const ov = document.getElementById('moviesOverlay');
    if (!ov) return;
    if (!ov.classList.contains('show')) lockBodyScroll();
    ov.classList.add('show');
    ov.scrollTop = 0;
    if (!_movies.length) document.getElementById('moviesList').innerHTML = '<p class="poems-empty">불러오는 중…</p>';
    else renderMovies();
    await loadMovies();
    renderMovies();
}
function closeMovies() {
    const ov = document.getElementById('moviesOverlay');
    if (ov.classList.contains('show')) { ov.classList.remove('show'); unlockBodyScroll(); }
}

async function fetchMoviePoster(id) {
    try {
        const { data, error } = await sb.from('movies').select('poster').eq('id', id).single();
        if (error) throw error;
        return data && data.poster;
    } catch (e) {
        return null;
    }
}

async function openMovieView(id) {
    const m = _movies.find(x => String(x.id) === String(id));
    if (!m) return;
    const img = document.getElementById('mvPoster');
    img.src = m.thumb || '';
    document.getElementById('mvTitle').textContent = m.title || '';
    document.getElementById('mvTitle').style.display = m.title ? '' : 'none';
    document.getElementById('mvDate').textContent = movieDate(m).replace(/-/g, '.');
    document.getElementById('movieViewOverlay').classList.add('show');
    const full = await fetchMoviePoster(m.id);
    if (full && document.getElementById('movieViewOverlay').classList.contains('show')) img.src = full;
}
function closeMovieView() {
    document.getElementById('movieViewOverlay').classList.remove('show');
}

function openMovieActions(id) {
    _movieActionId = id;
    document.getElementById('movieActionOverlay').classList.add('show');
}
function closeMovieActions() {
    _movieActionId = null;
    document.getElementById('movieActionOverlay').classList.remove('show');
}

function renderMoviePosterPick() {
    const box = document.getElementById('mePosterPick');
    const src = _movieEdit.poster || _movieEdit.thumb;
    box.classList.toggle('has', !!src);
    box.innerHTML = src
        ? `<img src="${src}" alt=""><span class="me-change">포스터 바꾸기</span>`
        : '<span class="me-plus">+</span><span class="me-hint">포스터 사진 넣기</span>';
}

async function openMovieEdit(id) {
    const m = id != null ? _movies.find(x => String(x.id) === String(id)) : null;
    _movieEdit = { id: m ? m.id : null, poster: null, thumb: m ? m.thumb : null, changed: false };
    document.getElementById('meTitle').textContent = m ? '✏️ 영화 편집' : '🎬 영화 추가';
    document.getElementById('meTitleInput').value = m ? (m.title || '') : '';
    document.getElementById('meDateInput').value = m ? movieDate(m) : getMealKey(new Date());
    document.getElementById('meFile').value = '';
    renderMoviePosterPick();
    document.getElementById('movieEditOverlay').classList.add('show');
}
function closeMovieEdit() {
    document.getElementById('movieEditOverlay').classList.remove('show');
}

async function onMoviePosterPicked(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
        const poster = await resizeImageFile(file, 1000, 0.85);
        const thumb = await makeThumbFromDataUrl(poster, 360, 0.78);
        _movieEdit.poster = poster;
        _movieEdit.thumb = thumb;
        _movieEdit.changed = true;
        renderMoviePosterPick();
    } catch (err) {
        showToast('사진을 불러오지 못했어요 😢');
    }
}

async function saveMovie() {
    const isEdit = _movieEdit.id != null;
    if (!isEdit && !_movieEdit.poster) { showToast('포스터 사진을 넣어 주세요'); return; }
    if (!sb) { showToast('저장소에 연결할 수 없어요'); return; }
    const row = {
        title: document.getElementById('meTitleInput').value.trim(),
        watch_date: document.getElementById('meDateInput').value || getMealKey(new Date()),
    };
    if (_movieEdit.changed) { row.poster = _movieEdit.poster; row.thumb = _movieEdit.thumb; }
    const btn = document.getElementById('meSave');
    btn.disabled = true;
    try {
        const q = isEdit
            ? sb.from('movies').update(row).eq('id', _movieEdit.id)
            : sb.from('movies').insert(row);
        const { data, error } = await q.select('id,title,thumb,watch_date,created_at').single();
        if (error) throw error;
        if (isEdit) _movies = _movies.map(m => String(m.id) === String(data.id) ? data : m);
        else _movies.push(data);
        sortMovies();
        _moviesLoaded = true;
        updateMoviesCount();
        closeMovieEdit();
        renderMovies();
        showToast(isEdit ? '영화를 수정했어요 ✏️' : '영화를 담았어요 🎬');
    } catch (err) {
        console.warn('영화 저장 실패:', err);
        showToast('저장에 실패했어요 😢');
    } finally {
        btn.disabled = false;
    }
}

async function deleteMovie(id) {
    const m = _movies.find(x => String(x.id) === String(id));
    if (!m || !sb) return;
    if (!confirm(m.title ? `'${m.title}'을(를) 삭제할까요?` : '이 영화를 삭제할까요?')) return;
    try {
        const { error } = await sb.from('movies').delete().eq('id', id);
        if (error) throw error;
        _movies = _movies.filter(x => String(x.id) !== String(id));
        updateMoviesCount();
        renderMovies();
        showToast('삭제했어요');
    } catch (err) {
        showToast('삭제에 실패했어요 😢');
    }
}

(function setupMovies() {
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    on('openMovies', 'click', openMovies);
    on('moviesClose', 'click', closeMovies);
    on('movieAddBtn', 'click', () => openMovieEdit(null));
    on('movieEditClose', 'click', closeMovieEdit);
    on('mePosterPick', 'click', () => document.getElementById('meFile').click());
    on('meFile', 'change', onMoviePosterPicked);
    on('meSave', 'click', saveMovie);
    on('mvClose', 'click', closeMovieView);
    on('moaEdit', 'click', () => { const id = _movieActionId; closeMovieActions(); if (id != null) openMovieEdit(id); });
    on('moaDelete', 'click', () => { const id = _movieActionId; closeMovieActions(); if (id != null) deleteMovie(id); });
    on('moaCancel', 'click', closeMovieActions);
    ['movieActionOverlay', 'movieEditOverlay', 'movieViewOverlay'].forEach(oid => {
        const ov = document.getElementById(oid);
        if (ov) ov.addEventListener('click', e => { if (e.target === ov) ov.classList.remove('show'); });
    });
})();

// ==================== 너를 위한 시 (시·문구 모음) ====================
let _poems = [];
let _poemsLoaded = false;
let _poemActionId = null;
let _editingPoemId = null;

async function loadPoems() {
    if (!sb) return _poems;
    try {
        const { data, error } = await sb.from('poems').select('*').order('created_at', { ascending: false });
        if (error) throw error;
        _poems = data || [];
        sortPoems();
        _poemsLoaded = true;
        updatePoemsCount();
    } catch (e) {
        console.warn('글 로드 실패:', e);
        _poemsLoaded = false;
    }
    return _poems;
}

// 글 날짜: 직접 고른 날짜(post_date)가 우선, 없으면 올린 날
function poemDate(p) {
    if (p.post_date) return String(p.post_date).slice(0, 10);
    const d = new Date(p.created_at);
    return isNaN(d) ? '' : getMealKey(d);
}
function updatePoemsCount() {
    const el = document.getElementById('poemsCount');
    if (el) el.textContent = _poems.length ? `${_poems.length}편` : '';
}

function formatPoemDate(p) {
    return poemDate(p).replace(/-/g, '.');
}
// 최신 날짜가 위, 같은 날이면 나중에 올린 게 위
function sortPoems() {
    _poems.sort((a, b) => poemDate(b).localeCompare(poemDate(a))
        || String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

function poemTileTitle(p) {
    if (p.title) return p.title;
    const first = String(p.body || '').split('\n').find(l => l.trim()) || '';
    return first.length > 24 ? first.slice(0, 24) + '…' : first;
}

function renderPoems() {
    const list = document.getElementById('poemsList');
    if (!list) return;
    if (!_poemsLoaded && !_poems.length) {
        list.innerHTML = '<p class="poems-empty">글을 불러오지 못했어요.<br>Supabase에 <b>poems</b> 테이블이 있는지 확인해 주세요.</p>';
        return;
    }
    if (!_poems.length) {
        list.innerHTML = '<p class="poems-empty">아직 담긴 글이 없어요.<br>오른쪽 위 <b>+</b>로 첫 글을 넣어 보세요.</p>';
        return;
    }
    // 정사각형 카드에 제목만 — 누르면 전체 글
    list.innerHTML = '<div class="poem-grid">' + _poems.map(p => `
        <button class="poem-tile${p.title ? '' : ' untitled'}" data-id="${p.id}">
            <span class="pt-inner">
                <span class="pt-title">${escapeHtml(poemTileTitle(p))}</span>
                ${p.author ? `<span class="pt-author">${escapeHtml(p.author)}</span>` : ''}
                <span class="pt-date">${formatPoemDate(p)}</span>
            </span>
        </button>`).join('') + '</div>';

    // 짧게 누르면 읽기 / 길게 누르면 편집·삭제 메뉴
    list.querySelectorAll('.poem-tile').forEach(el => {
        const id = el.dataset.id;
        let timer = null, longPressed = false, sx = 0, sy = 0;
        const start = (x, y) => {
            longPressed = false; sx = x; sy = y;
            timer = setTimeout(() => {
                timer = null;
                longPressed = true;
                if (navigator.vibrate) navigator.vibrate(30);
                openPoemActions(id);
            }, 550);
        };
        const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
        el.addEventListener('touchstart', e => start(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
        el.addEventListener('touchmove', e => {
            if (Math.abs(e.touches[0].clientX - sx) > 10 || Math.abs(e.touches[0].clientY - sy) > 10) cancel();
        }, { passive: true });
        el.addEventListener('touchend', cancel);
        el.addEventListener('touchcancel', cancel);
        el.addEventListener('mousedown', e => start(e.clientX, e.clientY));
        el.addEventListener('mouseup', cancel);
        el.addEventListener('mouseleave', cancel);
        el.addEventListener('contextmenu', e => e.preventDefault());
        el.addEventListener('click', () => {
            if (longPressed) { longPressed = false; return; }
            openPoemReader(id);
        });
    });
}

function openPoemReader(id) {
    const p = _poems.find(x => String(x.id) === String(id));
    if (!p) return;
    document.getElementById('poemReadContent').innerHTML = `
        ${p.title ? `<h4 class="poem-title">${escapeHtml(p.title)}</h4>` : ''}
        ${p.author ? `<p class="poem-author">${escapeHtml(p.author)}</p>` : ''}
        <div class="poem-body">${escapeHtml(p.body || '')}</div>
        <p class="poem-date">${formatPoemDate(p)}</p>`;
    const ov = document.getElementById('poemReadOverlay');
    ov.classList.add('show');
    const m = ov.querySelector('.poem-read-modal');
    if (m) m.scrollTop = 0;
}
function closePoemReader() {
    document.getElementById('poemReadOverlay').classList.remove('show');
}

async function openPoems() {
    const ov = document.getElementById('poemsOverlay');
    if (!ov) return;
    if (!ov.classList.contains('show')) lockBodyScroll();
    ov.classList.add('show');
    ov.scrollTop = 0;
    if (!_poems.length) document.getElementById('poemsList').innerHTML = '<p class="poems-empty">불러오는 중…</p>';
    else renderPoems();
    await loadPoems();
    renderPoems();
}

function closePoems() {
    const ov = document.getElementById('poemsOverlay');
    if (ov.classList.contains('show')) { ov.classList.remove('show'); unlockBodyScroll(); }
}

function openPoemActions(id) {
    _poemActionId = id;
    document.getElementById('poemActionOverlay').classList.add('show');
}
function closePoemActions() {
    _poemActionId = null;
    document.getElementById('poemActionOverlay').classList.remove('show');
}

function openPoemEdit(id) {
    const p = id != null ? _poems.find(x => String(x.id) === String(id)) : null;
    _editingPoemId = p ? p.id : null;
    document.getElementById('poTitle').textContent = p ? '✏️ 글 편집' : '✒️ 글 추가';
    document.getElementById('poTitleInput').value = p ? (p.title || '') : '';
    document.getElementById('poAuthorInput').value = p ? (p.author || '') : '';
    document.getElementById('poBodyInput').value = p ? (p.body || '') : '';
    document.getElementById('poDateInput').value = p ? poemDate(p) : getMealKey(new Date());
    document.getElementById('poemEditOverlay').classList.add('show');
}
function closePoemEdit() {
    document.getElementById('poemEditOverlay').classList.remove('show');
}

async function savePoem() {
    const title = document.getElementById('poTitleInput').value.trim();
    const author = document.getElementById('poAuthorInput').value.trim();
    // 앞뒤 빈 줄만 정리하고 줄바꿈·연 구분은 그대로
    const body = document.getElementById('poBodyInput').value.replace(/^(\s*\n)+/, '').replace(/\s+$/, '');
    if (!body.trim()) { showToast('본문을 입력해 주세요'); return; }
    if (!sb) { showToast('저장소에 연결할 수 없어요'); return; }
    const post_date = document.getElementById('poDateInput').value || getMealKey(new Date());
    const row = { title, author, body, post_date };
    const isEdit = _editingPoemId != null;
    const btn = document.getElementById('poSave');
    btn.disabled = true;
    const run = r => (isEdit
        ? sb.from('poems').update(r).eq('id', _editingPoemId)
        : sb.from('poems').insert(r)).select().single();
    try {
        let { data, error } = await run(row);
        // post_date 칸이 아직 없으면 날짜 없이 저장
        if (error && /post_date/.test(error.message || '')) {
            const { post_date: _omit, ...rest } = row;
            ({ data, error } = await run(rest));
            if (!error) setTimeout(() => showToast('날짜를 저장하려면 Supabase에 post_date 칸을 추가해 주세요'), 1800);
        }
        if (error) throw error;
        if (isEdit) _poems = _poems.map(p => String(p.id) === String(data.id) ? data : p);
        else _poems.unshift(data);
        updatePoemsCount();
        sortPoems();
        _poemsLoaded = true;
        closePoemEdit();
        renderPoems();
        if (!isEdit) document.getElementById('poemsOverlay').scrollTo({ top: 0, behavior: 'smooth' });
        showToast(isEdit ? '글을 수정했어요 ✏️' : '글을 담았어요 ✒️');
    } catch (e) {
        console.warn('글 저장 실패:', e);
        showToast('저장에 실패했어요 😢');
    } finally {
        btn.disabled = false;
    }
}

async function deletePoem(id) {
    const p = _poems.find(x => String(x.id) === String(id));
    if (!p || !sb) return;
    if (!confirm(p.title ? `'${p.title}'을(를) 삭제할까요?` : '이 글을 삭제할까요?')) return;
    try {
        const { error } = await sb.from('poems').delete().eq('id', id);
        if (error) throw error;
        _poems = _poems.filter(x => String(x.id) !== String(id));
        updatePoemsCount();
        renderPoems();
        showToast('삭제했어요');
    } catch (e) {
        showToast('삭제에 실패했어요 😢');
    }
}

(function setupPoems() {
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    on('openPoems', 'click', openPoems);
    on('poemsClose', 'click', closePoems);
    on('poemAddBtn', 'click', () => openPoemEdit(null));
    on('poemEditClose', 'click', closePoemEdit);
    on('poSave', 'click', savePoem);
    on('poaEdit', 'click', () => { const id = _poemActionId; closePoemActions(); if (id != null) openPoemEdit(id); });
    on('poaDelete', 'click', () => { const id = _poemActionId; closePoemActions(); if (id != null) deletePoem(id); });
    on('poaCancel', 'click', closePoemActions);
    on('poemReadClose', 'click', closePoemReader);
    ['poemActionOverlay', 'poemEditOverlay', 'poemReadOverlay'].forEach(oid => {
        const ov = document.getElementById(oid);
        if (ov) ov.addEventListener('click', e => { if (e.target === ov) ov.classList.remove('show'); });
    });
})();

// ==================== 크리스마스 시즌 (12/1 ~ 1/1) ====================
function isXmasSeason(d) {
    d = d || new Date();
    const m = d.getMonth() + 1, day = d.getDate();
    return m === 12 || (m === 1 && day === 1);
}

const XMAS_LIGHT_COLORS = ['#fff4cc', '#ffe08a', '#fff9e6', '#ffd27a'];

// 위쪽 반짝이는 전구 줄 — 화면 폭에 맞춰 전구 개수 계산
function renderXmasLights() {
    let wrap = document.getElementById('xmasLights');
    if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'xmasLights';
        wrap.className = 'xmas-lights';
        wrap.setAttribute('aria-hidden', 'true');
        document.body.prepend(wrap);
    }
    const w = document.documentElement.clientWidth;
    const gap = w < 500 ? 30 : 38;
    const n = Math.max(6, Math.floor(w / gap));
    const step = w / n;
    const sag = 7;
    let wire = `M0 4`;
    let bulbs = '';
    for (let i = 0; i < n; i++) {
        const x0 = i * step, x1 = x0 + step, mx = x0 + step / 2;
        wire += ` Q${mx} ${4 + sag * 2} ${x1} 4`;
        const color = XMAS_LIGHT_COLORS[i % XMAS_LIGHT_COLORS.length];
        const by = 4 + sag;   // 줄이 가장 처진 곳에 전구
        const delay = ((i * 0.37) % 1.6).toFixed(2);
        const dur = (1.8 + (i * 0.53) % 1.4).toFixed(2);
        bulbs += `<g class="xl-bulb" style="animation-delay:${delay}s;animation-duration:${dur}s">`
            + `<circle cx="${mx}" cy="${by + 4}" r="7" fill="url(#xlGlow)"/>`
            + `<circle cx="${mx}" cy="${by + 4}" r="2.2" fill="${color}"/>`
            + `</g>`;
    }
    wrap.innerHTML = `<svg width="${w}" height="30" viewBox="0 0 ${w} 30">`
        + `<defs><radialGradient id="xlGlow"><stop offset="0" stop-color="#ffe9a8" stop-opacity="0.9"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient></defs>`
        + `<path d="${wire}" fill="none" stroke="#3d3a36" stroke-opacity="0.55" stroke-width="1"/>${bulbs}</svg>`;
}

// 위쪽 배경에 서 있는 트리 (따뜻한 전구가 반짝임)
function xmasTreeSvg(w, h, seed) {
    const lights = [
        [50, 40], [42, 54], [58, 52], [35, 70], [51, 68], [65, 74],
        [28, 88], [44, 86], [59, 92], [72, 88], [38, 102], [55, 106],
    ].map(([x, y], i) => `<circle class="xt-light" cx="${x}" cy="${y}" r="2.3" fill="${XMAS_LIGHT_COLORS[i % XMAS_LIGHT_COLORS.length]}" style="animation-delay:${(((i + seed) * 0.31) % 1.6).toFixed(2)}s"/>`).join('');
    return `<svg viewBox="0 0 100 130" width="${w}" height="${h}">
        <defs>
            <linearGradient id="xtg${seed}" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stop-color="#3f8a68"/><stop offset="1" stop-color="#1f5a43"/>
            </linearGradient>
            <radialGradient id="xstar${seed}"><stop offset="0" stop-color="#fff6d0"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient>
        </defs>
        <rect x="45" y="110" width="10" height="14" rx="2" fill="#6d4c41"/>
        <path d="M50 22 L74 60 L62 60 L82 88 L68 88 L88 114 L12 114 L32 88 L18 88 L38 60 L26 60 Z" fill="url(#xtg${seed})"/>
        <path d="M34 62 Q50 70 66 60 M24 90 Q50 100 76 88" fill="none" stroke="#ffe9b0" stroke-opacity="0.35" stroke-width="1.2" stroke-linecap="round"/>
        ${lights}
        <circle class="xt-glow" cx="50" cy="18" r="14" fill="url(#xstar${seed})"/>
        <path class="xt-star" d="M50 8 L53 15.5 L61 16 L55 21 L57 29 L50 24.5 L43 29 L45 21 L39 16 L47 15.5 Z" fill="#ffd96b"/>
    </svg>`;
}
// 직접 그린 산타 썰매 / 루돌프 — 따로 움직여서 루돌프가 끌고 썰매가 끌려옴
const XMAS_SLEIGH_SVG = `<svg viewBox="-16 0 140 80" width="119" height="68" overflow="visible"><defs> <linearGradient id="slBody" x1="0" x2="0" y1="0" y2="1"> <stop offset="0" stop-color="#ef4b45"/><stop offset="1" stop-color="#a61d1d"/> </linearGradient> <linearGradient id="slCoat" x1="0" x2="1" y1="0" y2="1"> <stop offset="0" stop-color="#f05a4f"/><stop offset="1" stop-color="#b3221f"/> </linearGradient> <linearGradient id="slFur" x1="0" x2="0" y1="0" y2="1"> <stop offset="0" stop-color="#b9875c"/><stop offset="1" stop-color="#8a5e3c"/> </linearGradient> <linearGradient id="slGold" x1="0" x2="1"> <stop offset="0" stop-color="#f7d774"/><stop offset="1" stop-color="#d49a2a"/> </linearGradient> <radialGradient id="slNoseGlow"><stop offset="0" stop-color="#ff5a5a" stop-opacity="0.9"/><stop offset="1" stop-color="#ff5a5a" stop-opacity="0"/></radialGradient> </defs> <g class="sl-spray" fill="#ffffff"> <circle cx="4" cy="72" r="2.2"/><circle cx="-3" cy="68" r="1.6"/><circle cx="-8" cy="74" r="1.3"/><circle cx="1" cy="64" r="1.1"/><circle cx="-12" cy="70" r="0.9"/> </g> <path d="M17 46 Q11 22 27 17 Q40 13 44 30 L42 48 Z" fill="#7a5236"/> <path d="M20 44 Q17 28 26 22" fill="none" stroke="#5e3d27" stroke-width="1.2" opacity="0.7"/> <rect x="25" y="11" width="9" height="8" rx="1.2" fill="#3e8e5e"/><path d="M29.5 11 V19 M25 15 H34" stroke="#f7d774" stroke-width="1.2"/> <rect x="33" y="14" width="7" height="6" rx="1" fill="#4a7bd1"/><path d="M36.5 14 V20" stroke="#fff" stroke-width="1"/> <g class="sl-santa"> <path d="M40 58 Q37 34 54 29 Q70 26 75 40 L77 58 Z" fill="url(#slCoat)"/> <path d="M58 30 L60 58" stroke="#ffffff" stroke-width="4.5" stroke-linecap="round"/> <rect x="41" y="47" width="36" height="5" rx="1.5" fill="#2b2b2b"/> <rect x="56" y="46.2" width="7" height="6.6" rx="1.2" fill="none" stroke="url(#slGold)" stroke-width="1.6"/> <path d="M68 35 Q80 37 90 42" fill="none" stroke="#c9302b" stroke-width="7" stroke-linecap="round"/> <path d="M86 40.5 L89 42.2" stroke="#ffffff" stroke-width="7.6" stroke-linecap="butt"/> <circle cx="93" cy="43" r="4" fill="#2f2f2f"/> <circle cx="61" cy="20" r="7.6" fill="#ffd3ac"/> <circle cx="66.5" cy="22" r="2" fill="#ff9e9e" opacity="0.7"/> <path d="M62.4 17.6 Q63.6 16.6 64.8 17.6" fill="none" stroke="#3a2a22" stroke-width="1.1" stroke-linecap="round"/> <circle cx="68.4" cy="20.4" r="1.9" fill="#f6a98c"/> <path d="M53 20 Q52 31 59 36 Q63 38 67 35 Q72 31 70 23 Q66 27 61 26 Q56 25 53 20 Z" fill="#ffffff"/> <path d="M55 29 Q57 31 59 30 M60 33 Q62 34 64 32" fill="none" stroke="#e6e9ee" stroke-width="1"/> <ellipse cx="65" cy="23.6" rx="3.6" ry="1.9" fill="#ffffff"/> <ellipse cx="70" cy="23.2" rx="2.6" ry="1.6" fill="#ffffff"/> <path d="M53 14 Q54 4 64 5 Q70 6 71 13 Z" fill="#d7322f"/> <path class="sl-hat" d="M56 8 Q48 2 41 7 L44 10 Q50 7 56 11 Z" fill="#c62b28"/> <circle class="sl-hat" cx="40.5" cy="8.5" r="3.2" fill="#ffffff"/> <rect x="51.5" y="12.2" width="21" height="4.6" rx="2.3" fill="#ffffff"/> </g> <path d="M10 34 Q6 30 9 26 Q13 22 17 27 Q19 30 18 34 L20 56 Q22 62 30 62 L92 62 Q104 62 108 52 Q110 46 115 46 Q121 46 120 52 Q119 56 115 56" fill="none" stroke="url(#slGold)" stroke-width="2.2" stroke-linecap="round"/> <path d="M12 34 Q11 62 32 64 L92 64 Q106 64 110 52 Q112 47 116 48 Q118 50 114 54 Q108 66 92 66 L30 66 Q12 66 10 46 Z" fill="url(#slBody)"/> <path d="M18 56 Q40 60 60 56 Q80 52 104 57" fill="none" stroke="#f7d774" stroke-width="1.4" opacity="0.9"/> <path d="M30 60 q4 -5 8 0 q4 5 8 0" fill="none" stroke="#f7d774" stroke-width="1.1"/> <path d="M26 66 L24 75 M58 66 L58 75 M90 66 L92 75" stroke="url(#slGold)" stroke-width="2.2" stroke-linecap="round"/> <path d="M6 72 Q4 76 10 76 L108 76 Q120 76 122 68 Q123 62 117 62 Q113 63 115 67" fill="none" stroke="url(#slGold)" stroke-width="2.8" stroke-linecap="round"/> </svg>`;
const XMAS_DEER_SVG = `<svg viewBox="124 0 78 80" width="66.3" height="68" overflow="visible"><defs> <linearGradient id="sdBody" x1="0" x2="0" y1="0" y2="1"> <stop offset="0" stop-color="#ef4b45"/><stop offset="1" stop-color="#a61d1d"/> </linearGradient> <linearGradient id="sdCoat" x1="0" x2="1" y1="0" y2="1"> <stop offset="0" stop-color="#f05a4f"/><stop offset="1" stop-color="#b3221f"/> </linearGradient> <linearGradient id="sdFur" x1="0" x2="0" y1="0" y2="1"> <stop offset="0" stop-color="#b9875c"/><stop offset="1" stop-color="#8a5e3c"/> </linearGradient> <linearGradient id="sdGold" x1="0" x2="1"> <stop offset="0" stop-color="#f7d774"/><stop offset="1" stop-color="#d49a2a"/> </linearGradient> <radialGradient id="sdNoseGlow"><stop offset="0" stop-color="#ff5a5a" stop-opacity="0.9"/><stop offset="1" stop-color="#ff5a5a" stop-opacity="0"/></radialGradient> </defs> <g class="sl-deer"> <g transform="translate(141 52)"><g class="sl-leg back-far"><path d="M-2.6 -1 L2.6 -1 L1.6 11 L-1.6 11 Z" fill="#7a5236"/><circle cx="0" cy="11" r="1.6" fill="#7a5236"/><g transform="translate(0 11)"><g class="sl-shin back-far"><path d="M-1.3 0 L1.3 0 L1 10 L-1 10 Z" fill="#6a4630"/><path d="M-2.2 9.7 L2.4 9.7 L2 12.6 L-2 12.6 Z" fill="#2b1d15"/></g></g></g></g><g transform="translate(170 52)"><g class="sl-leg front-far"><path d="M-2.6 -1 L2.6 -1 L1.6 11 L-1.6 11 Z" fill="#7a5236"/><circle cx="0" cy="11" r="1.6" fill="#7a5236"/><g transform="translate(0 11)"><g class="sl-shin front-far"><path d="M-1.3 0 L1.3 0 L1 10 L-1 10 Z" fill="#6a4630"/><path d="M-2.2 9.7 L2.4 9.7 L2 12.6 L-2 12.6 Z" fill="#2b1d15"/></g></g></g></g>  <path d="M132 47 Q130 36 145 35 L168 35 Q181 35 181 46 Q181 56 168 56 L145 56 Q132 56 132 47 Z" fill="url(#sdFur)"/> <ellipse cx="157" cy="53" rx="14" ry="3" fill="#d9b48c" opacity="0.85"/> <path class="sl-tail" d="M133 42 Q126 38 128 34 Q132 36 134 40 Z" fill="#f3e6d6"/> <path d="M168 40 Q172 28 180 22 L188 27 Q182 34 179 46 Z" fill="url(#sdFur)"/> <path d="M181 21 Q185 18 190 21 L197 25 Q199 28 195 30 L186 30 Q180 28 181 21 Z" fill="#b9875c"/> <path d="M190 27 Q194 29 197 27" fill="none" stroke="#7d5436" stroke-width="0.8"/> <path d="M179 19 Q174 15 175 22 Q177 23 180 21 Z" fill="#a0704a"/> <circle cx="186" cy="22.6" r="1.4" fill="#2a1c14"/><circle cx="186.4" cy="22.1" r="0.45" fill="#fff"/> <g fill="none" stroke="#6b4a33" stroke-width="1.7" stroke-linecap="round"> <path d="M182 19 Q178 11 181 3"/><path d="M180.4 12 L175 9"/><path d="M180.6 7 L177 3.5"/> <path d="M185 19 Q190 12 189 5"/><path d="M188.6 12 L194 9.5"/><path d="M189.2 8 L193 4"/> </g> <circle class="sl-nose-glow" cx="198" cy="25.5" r="7" fill="url(#sdNoseGlow)"/> <circle class="sl-nose" cx="198" cy="25.5" r="2.8" fill="#ff3434"/> <circle cx="197.2" cy="24.6" r="0.8" fill="#ffd0d0"/> <path d="M172 34 Q176 42 181 44" fill="none" stroke="#c62828" stroke-width="3" stroke-linecap="round"/> <circle cx="176" cy="41" r="2" fill="url(#sdGold)"/><circle cx="179.5" cy="43.2" r="1.8" fill="url(#sdGold)"/> <path d="M143 38 Q156 46 170 38" fill="none" stroke="#c62828" stroke-width="2.4"/> <path d="M186 29 Q190 31 194 29" fill="none" stroke="#c62828" stroke-width="1.6"/> <g transform="translate(145 52)"><g class="sl-leg back-near"><path d="M-2.6 -1 L2.6 -1 L1.6 11 L-1.6 11 Z" fill="#93643f"/><circle cx="0" cy="11" r="1.6" fill="#93643f"/><g transform="translate(0 11)"><g class="sl-shin back-near"><path d="M-1.3 0 L1.3 0 L1 10 L-1 10 Z" fill="#835735"/><path d="M-2.2 9.7 L2.4 9.7 L2 12.6 L-2 12.6 Z" fill="#2b1d15"/></g></g></g></g><g transform="translate(166 52)"><g class="sl-leg front-near"><path d="M-2.6 -1 L2.6 -1 L1.6 11 L-1.6 11 Z" fill="#93643f"/><circle cx="0" cy="11" r="1.6" fill="#93643f"/><g transform="translate(0 11)"><g class="sl-shin front-near"><path d="M-1.3 0 L1.3 0 L1 10 L-1 10 Z" fill="#835735"/><path d="M-2.2 9.7 L2.4 9.7 L2 12.6 L-2 12.6 Z" fill="#2b1d15"/></g></g></g></g>  </g> </svg>`;

// 루돌프는 달리고(발굽 리듬으로 몸이 들썩), 썰매는 고삐에 끌려 눈 굴곡을 타고 따라옴
function startSleighRide() {
    const bg = document.getElementById('xmasBg');
    const sleigh = bg && bg.querySelector('.xmas-sleigh');
    const deer = bg && bg.querySelector('.xmas-deer');
    const rein = bg && bg.querySelector('.xmas-rein path');
    const floor = bg && bg.querySelector('.xmas-snowfloor path');
    if (!sleigh || !deer || !rein || !floor) return;

    // 눈 바닥 윗선(viewBox 400x40) x → y 표
    const pts = [];
    const total = floor.getTotalLength();
    for (let l = 0; l <= total; l += 2) {
        const p = floor.getPointAtLength(l);
        if (pts.length && p.x < pts[pts.length - 1].x) break;
        pts.push(p);
        if (p.x >= 400) break;
    }
    const yAt = x => {
        if (x <= pts[0].x) return pts[0].y;
        for (let i = 1; i < pts.length; i++) {
            if (pts[i].x >= x) {
                const a = pts[i - 1], b = pts[i];
                return a.y + (b.y - a.y) * ((x - a.x) / ((b.x - a.x) || 1));
            }
        }
        return pts[pts.length - 1].y;
    };

    const SC = 0.85;                          // 그림 1단위 = 0.85px
    const FLOOR_H = 26;                       // .xmas-snowfloor 높이
    const GROUND = 76 * SC;                   // 러너·발굽 바닥선
    // 썰매(그림 x -16 기준): 러너 뒤 6, 앞 112 / 손 (93,43)
    const S_BACK = (6 + 16) * SC, S_FRONT = (112 + 16) * SC, HAND = [(93 + 16) * SC, 43 * SC];
    // 루돌프(그림 x 124 기준): 뒷발 140, 앞발 171 / 굴레 (143,40)
    const D_BACK = (140 - 124) * SC, D_FRONT = (171 - 124) * SC, HARNESS = [(143 - 124) * SC, 40 * SC];
    const GAP = (124 + 16) * SC;              // 썰매 왼쪽 → 루돌프 왼쪽 기본 간격
    const RUN = 7000, REST = 700;             // 달리는 시간 / 사라져 있는 시간
    const STRIDE = 360;                       // 발 구르는 주기(ms) — CSS 다리 애니메이션과 맞춤
    sleigh.style.transformOrigin = S_BACK + 'px ' + GROUND + 'px';
    deer.style.transformOrigin = D_BACK + 'px ' + GROUND + 'px';

    // 바닥에 닿는 두 점으로 위치·기울기 계산 → transform, 그리고 그림 속 한 점의 화면 좌표
    const pose = (el, x, back, front, lift, extraRot, ys) => {
        const yb = ys(x + back), yf = ys(x + front);
        const ang = Math.atan2(yf - yb, front - back) + extraRot;
        const tx = x, ty = yb - GROUND + 2 - lift;
        el.style.transform = `translate(${tx}px, ${ty}px) rotate(${ang}rad)`;
        return ([px, py]) => {
            const dx = px - back, dy = py - GROUND, c = Math.cos(ang), s = Math.sin(ang);
            return [tx + back + dx * c - dy * s, ty + GROUND + dx * s + dy * c];
        };
    };

    const draw = (deerX, now) => {
        const bw = bg.clientWidth, top = bg.clientHeight - FLOOR_H;
        const ys = px => top + yAt(px / bw * 400) * FLOOR_H / 40;
        const ph = (now % STRIDE) / STRIDE * Math.PI * 2;
        // 루돌프: 발 구를 때마다 몸이 위로 튀고 앞뒤로 살짝 기울어짐 (달리는 리듬)
        const lift = Math.abs(Math.sin(ph)) * 2.2;
        const pitch = Math.sin(ph) * 0.05;
        const toDeer = pose(deer, deerX, D_BACK, D_FRONT, lift, pitch, ys);
        // 썰매: 고삐가 당겼다 풀렸다 → 간격이 미세하게 변하고, 러너가 눈 굴곡에 덜컹
        const tug = Math.sin(ph - 0.9) * 2.4;
        const jolt = Math.max(0, Math.sin(ph * 2 + 1)) * 0.6;
        const toSleigh = pose(sleigh, deerX - GAP - tug, S_BACK, S_FRONT, jolt, Math.sin(ph - 0.9) * 0.012, ys);
        // 고삐: 손 → 굴레, 당겨질 때 팽팽, 풀릴 때 살짝 처짐
        const [hx, hy] = toSleigh(HAND), [rx, ry] = toDeer(HARNESS);
        const sag = 3 + tug * 0.9;
        rein.setAttribute('d', `M${hx.toFixed(1)} ${hy.toFixed(1)} Q${((hx + rx) / 2).toFixed(1)} ${(Math.max(hy, ry) + sag).toFixed(1)} ${rx.toFixed(1)} ${ry.toFixed(1)}`);
    };

    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) {
        draw(bg.clientWidth * 0.62, 0);
        return;
    }
    const parts = [sleigh, deer, rein.parentNode];
    const t0 = performance.now();
    const frame = (now) => {
        if (!sleigh.isConnected) return;
        const c = (now - t0) % (RUN + REST);
        if (c > RUN) {
            parts.forEach(p => { p.style.visibility = 'hidden'; });
        } else {
            parts.forEach(p => { p.style.visibility = ''; });
            const bw = bg.clientWidth;
            const span = bw + GAP + 66 + 140;     // 썰매 꼬리까지 화면 밖으로 완전히 빠질 때까지
            draw(-66 - 20 + (c / RUN) * span, now);
        }
        requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
}

// 크리스마스 장식을 페이지 곳곳에 무작위로 (카드 앞, 작고 반투명, 터치는 통과)
// deco: 1 트리 2 눈꽃 3 종 4 양말 5 리본볼 6 빨간볼 7 지팡이 8 초록볼 9 줄무늬볼 10 별 11 초록선물 12 빨간선물
function renderXmasScatter() {
    if (document.getElementById('xmasScatter')) return;
    const layer = document.createElement('div');
    layer.id = 'xmasScatter';
    layer.className = 'xmas-scatter';
    layer.setAttribute('aria-hidden', 'true');
    const POOL = 260;      // 미리 만들어 두는 장식 (필요한 만큼만 꺼내 씀)
    const PER_SCREEN = 15; // 한 화면에 놓을 후보 수 (중복 거르면 8~12개)
    const GAP = 16;        // 장식마다 둘레에 두는 보이지 않는 여유 공간(px)
    const TOP0 = 175;      // 위쪽 트리·썰매 장면은 비움
    const order = Array.from({ length: 12 }, (_, i) => i + 1).sort(() => Math.random() - 0.5);
    const items = [];
    for (let i = 0; i < POOL; i++) {
        const el = document.createElement('img');
        el.alt = '';
        el.style.display = 'none';
        const size = 16 + Math.round(Math.random() * 12);
        el.style.cssText += `;width:${size}px;opacity:${(0.32 + Math.random() * 0.16).toFixed(2)};--rot:${Math.round((Math.random() - 0.5) * 50)}deg;animation-delay:${(Math.random() * 4).toFixed(2)}s`;
        items.push({ el, size });
        layer.appendChild(el);
    }
    document.body.appendChild(layer);

    // 이미 놓인 장식은 절대 옮기지 않음 — 페이지가 길어지면 새로 생긴 아래쪽만 이어서 채움
    let kept = [];     // 위에서부터 순서대로 놓인 장식 {x, y, r}
    let filledTo = TOP0;
    let next = 0;      // 다음에 꺼낼 장식 번호
    let width = 0;

    const fillTo = () => {
        const W = layer.clientWidth, H = layer.clientHeight;
        const VH = window.innerHeight || 800;
        const bottom = H - 60;
        if (bottom - filledTo < 40) return;
        const cand = [];
        const want = Math.round((bottom - filledTo) / VH * PER_SCREEN);
        for (let k = 0; k < want && next < items.length; k++) {
            const it = items[next++];
            const r = it.size * 0.62;   // 세로로 긴 장식·기울기까지 감안한 반경
            const near = kept.slice(-30).concat(cand);
            for (let t = 0; t < 40; t++) {
                const x = 6 + r + Math.random() * (W - 12 - it.size);
                const y = filledTo + r + Math.random() * Math.max(1, bottom - filledTo - it.size);
                if (near.every(p => Math.hypot(p.x - x, p.y - y) >= p.r + r + GAP)) { cand.push({ x, y, r, it }); break; }
            }
        }
        // 한 화면 안에서는 12종이 겹치지 않게: 위에서부터 12종을 돌려 쓰고,
        // 같은 장식이 다시 나오는 자리는 한 화면 높이 이상 떨어져 있어야 함 (아니면 안 씀)
        cand.sort((a, b) => a.y - b.y);
        for (const p of cand) {
            const prev = kept[kept.length - 12];
            if (prev && p.y - prev.y < VH + 40) continue;
            const el = p.it.el;
            el.src = `xmas/deco-${order[kept.length % 12]}.png`;
            el.style.left = (p.x - p.it.size / 2) + 'px';
            el.style.top = (p.y - p.it.size * 0.6) + 'px';
            el.style.display = '';
            kept.push(p);
        }
        filledTo = bottom;
    };
    const reset = () => {
        items.forEach(it => { it.el.style.display = 'none'; });
        kept = []; filledTo = TOP0; next = 0;
    };

    width = layer.clientWidth;
    fillTo();
    requestAnimationFrame(() => layer.classList.add('ready'));
    // 사진이 불러와져 길어지면 아래만 이어 채우고, 화면 폭이 바뀔 때만 전체 새로 배치
    if (window.ResizeObserver) {
        let timer = null;
        new ResizeObserver(() => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                if (Math.abs(layer.clientWidth - width) > 2) { width = layer.clientWidth; reset(); }
                fillTo();
            }, 150);
        }).observe(layer);
    }
}

// 트리·반짝이는 모두 카드 뒤 배경 층에 — 기존 카드 위치는 그대로
function renderXmasTrees() {
    if (document.getElementById('xmasBg')) return;
    const bg = document.createElement('div');
    bg.id = 'xmasBg';
    bg.className = 'xmas-bg';
    bg.setAttribute('aria-hidden', 'true');
    // 눈 바닥 위에 트리 · 루돌프 · 산타 · 선물 · 눈사람
    bg.innerHTML = `<svg class="xmas-snowfloor" viewBox="0 0 400 40" preserveAspectRatio="none">`
        + `<path d="M0 16 Q40 6 90 12 T190 10 T300 13 T400 9 L400 40 L0 40 Z" fill="#ffffff" fill-opacity="0.92"/>`
        + `<path d="M0 24 Q70 16 150 22 T310 20 T400 22 L400 40 L0 40 Z" fill="#eef3f9"/>`
        + `</svg>`
        + `<div class="xmas-tree left">${xmasTreeSvg(62, 80, 1)}</div>`
        + `<div class="xmas-tree right">${xmasTreeSvg(51, 66, 2)}</div>`
        + `<div class="xmas-scene">`
        +   `<span class="xs-item xs-gift"><img src="xmas/gift.png" alt=""></span>`
        +   `<span class="xs-item xs-snowman"><img src="xmas/snowman.png" alt=""></span>`
        + `</div>`
        // 루돌프가 끄는 산타 썰매: 오른쪽으로 달려 사라졌다가 다시 왼쪽에서 등장
        + `<svg class="xmas-rein"><path d="" fill="none" stroke="#6b4228" stroke-width="1.1"/></svg>`
        + `<div class="xmas-sleigh">${XMAS_SLEIGH_SVG}</div>`
        + `<div class="xmas-deer">${XMAS_DEER_SVG}</div>`;
    // D-day 줄 안에 붙여서 D-day 높이가 바뀌어도 바닥·트리 위치가 따라감
    (document.getElementById('ddayBar') || document.body).appendChild(bg);

    // 화면 곳곳에 은은하게 반짝이는 별빛 (고정 배경)
    const sp = document.createElement('div');
    sp.className = 'xmas-sparkles';
    sp.setAttribute('aria-hidden', 'true');
    let html = '';
    for (let i = 0; i < 16; i++) {
        const x = (i * 61.8 + 7) % 100;
        const y = (i * 37.3 + 11) % 100;
        const size = 6 + (i % 4) * 2;
        const delay = ((i * 0.43) % 3).toFixed(2);
        const dur = (2.4 + (i % 5) * 0.5).toFixed(1);
        html += `<span style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;width:${size}px;height:${size}px;animation-delay:${delay}s;animation-duration:${dur}s"></span>`;
    }
    sp.innerHTML = html;
    document.body.prepend(sp);
}

// 눈 내리는 효과 (canvas, 터치는 그대로 통과)
let _snow = null;
function startSnow() {
    if (_snow) { _snow.canvas.style.display = ''; _snow.running = true; requestAnimationFrame(_snow.tick); return; }
    const canvas = document.createElement('canvas');
    canvas.className = 'snow-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, flakes = [];
    const make = (anywhere) => ({
        x: Math.random() * w,
        y: anywhere ? Math.random() * h : -10,
        r: 1 + Math.random() * 2.4,
        vy: 0.35 + Math.random() * 0.75,
        sway: 0.4 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        a: 0.55 + Math.random() * 0.4,
    });
    const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        w = window.innerWidth; h = window.innerHeight;
        canvas.width = w * dpr; canvas.height = h * dpr;
        canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const count = w < 768 ? 42 : 80;
        while (flakes.length < count) flakes.push(make(true));
        flakes.length = count;
    };
    resize();
    window.addEventListener('resize', resize);
    let last = performance.now();
    _snow = { canvas, running: true, tick: null };
    _snow.tick = (now) => {
        if (!_snow.running) return;
        const dt = Math.min((now - last) / 16.7, 3);
        last = now;
        ctx.clearRect(0, 0, w, h);
        for (const f of flakes) {
            f.phase += 0.012 * dt;
            f.y += f.vy * dt;
            f.x += Math.sin(f.phase) * f.sway * 0.35 * dt;
            if (f.y > h + 6) Object.assign(f, make(false));
            if (f.x < -6) f.x = w + 4; else if (f.x > w + 6) f.x = -4;
            ctx.globalAlpha = f.a;
            ctx.shadowColor = 'rgba(90, 110, 150, 0.55)';
            ctx.shadowBlur = 2.5;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
        }
        ctx.globalAlpha = 1;
        requestAnimationFrame(_snow.tick);
    };
    requestAnimationFrame(_snow.tick);
}
function stopSnow() {
    if (!_snow) return;
    _snow.running = false;
    _snow.canvas.style.display = 'none';
}

function setupXmas() {
    if (!isXmasSeason()) return;
    document.body.classList.add('xmas');

    // 갤러리 제목 💕 → 🎄
    const gt = document.querySelector('.gallery-title');
    if (gt) gt.textContent = '🎄 어진이';

    renderXmasLights();
    let lightsTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(lightsTimer);
        lightsTimer = setTimeout(renderXmasLights, 200);
    });
    renderXmasTrees();
    renderXmasScatter();
    startSleighRide();

    // 눈: 움직임 줄이기 설정이면 기본 꺼짐, ❄️ 버튼으로 끄고 켜기 (기억)
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let off = reduce;
    try { const v = localStorage.getItem('snowOff'); if (v !== null) off = v === '1'; } catch (e) { /* 저장소 막힘 */ }
    const btn = document.createElement('button');
    btn.className = 'snow-toggle' + (off ? ' off' : '');
    btn.setAttribute('aria-label', '눈 내리기 켜기/끄기');
    btn.textContent = '❄️';
    btn.addEventListener('click', () => {
        off = !off;
        btn.classList.toggle('off', off);
        try { localStorage.setItem('snowOff', off ? '1' : '0'); } catch (e) { /* 저장소 막힘 */ }
        if (off) stopSnow(); else startSnow();
        showToast(off ? '눈을 멈췄어요' : '눈이 내려요 ❄️');
    });
    document.body.appendChild(btn);
    if (!off) startSnow();
}

async function init() {
    try { updateDday(); } catch (e) { console.warn('D-day 표시 실패:', e); }
    try { setupXmas(); } catch (e) { console.warn('크리스마스 장식 실패:', e); }
    try { loadPlaces(); } catch (e) { console.warn('장소 로드 실패:', e); }
    try { loadMovies(); } catch (e) { console.warn('영화 로드 실패:', e); }
    try { loadPoems(); } catch (e) { console.warn('시 로드 실패:', e); }
    try { preloadNaverMap(); } catch (e) { /* 지도 미리 받기 실패해도 열 때 다시 시도 */ }
    try { updateEnglishPhrase(); } catch (e) { console.warn('영어 구문 표시 실패:', e); }
    // 날씨는 DB 로드를 기다리지 않고 즉시 병렬로 불러옴
    try {
        loadWeather();
        setInterval(loadWeather, 10 * 60 * 1000);
    } catch (e) { console.warn('날씨 로드 실패:', e); }
    try { await loadGallery(); } catch (e) { console.warn('갤러리 로드 실패:', e); }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

// 동적으로 추가되는 이모지(달력/메뉴/모달)도 자동으로 Twemoji 변환
function startEmojiWatcher() {
    if (!window.MutationObserver) { refreshEmoji(); return; }
    _emojiObserver = new MutationObserver(() => refreshEmoji());
    refreshEmoji(); // 첫 변환 (끝나면 내부에서 옵저버를 켬)
}
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startEmojiWatcher);
} else {
    startEmojiWatcher();
}
