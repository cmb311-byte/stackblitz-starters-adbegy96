import React, { useState, useEffect } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithCustomToken, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, onSnapshot, doc, setDoc, deleteDoc } from 'firebase/firestore';

// --- API & Constants ---
const apiKey = "AIzaSyBlM-Da8wRD10S_OCtqfRFzzGzqWdWbiQI"; // The execution environment provides the key at runtime.

const DEFAULT_FORMATS = [
  {
    id: 'f1',
    name: '겪은 일 쓰기',
    promptTemplate: '학생이 겪은 일에 대해 쓴 글이야. 학생의 경험에 깊이 공감해주고, 그 일로 인해 어떤 생각이나 느낌이 들었는지 조금 더 구체적으로 물어봐줘. 평가하지 말고 따뜻하게 격려해줘.'
  },
  {
    id: 'f2',
    name: '설명하는 글쓰기',
    promptTemplate: '학생이 어떤 대상을 설명하는 글이야. 설명하고자 하는 핵심 내용이 잘 전달되었다고 칭찬해주고, 읽는 사람이 더 쉽게 이해할 수 있도록 재미있는 예시나 비유를 하나 더 추가해보면 어떨지 다정하게 제안해줘.'
  },
  {
    id: 'f3',
    name: '소개하는 글쓰기',
    promptTemplate: '학생이 무언가를 소개하는 글이야. 소개하는 대상의 매력과 특징이 잘 드러났다고 칭찬해주고, 그 대상을 처음 보는 사람도 머릿속에 그림을 그릴 수 있도록 외모나 특징을 한 가지 더 자세히 묘사해보도록 따뜻하게 이끌어줘.'
  },
  {
    id: 'f4',
    name: '감상문 쓰기',
    promptTemplate: '학생이 책, 영화, 혹은 예술 작품 등을 보고 쓴 감상문이야. 단순한 줄거리나 내용 요약보다는 학생이 느낀 감동이나 생각의 변화에 집중해서 칭찬해줘. 그리고 만약 학생이 주인공(또는 작가)이었다면 어땠을지 상상해보는 질문을 던져줘.'
  },
  {
    id: 'f5',
    name: '에세이 쓰기',
    promptTemplate: '학생이 자신의 생각이나 주장을 담아 쓴 에세이야. 학생의 깊은 생각과 독창적인 시각을 칭찬해주고, 자신의 주장을 뒷받침할 수 있는 일상 속의 작은 경험담을 하나 더 추가해보면 어떨지 부드럽게 조언해줘.'
  },
  {
    id: 'f6',
    name: '일기 쓰기',
    promptTemplate: '학생이 오늘 하루를 돌아보며 쓴 일기야. 학생의 하루에 일어난 일과 감정에 깊이 공감해주고, 오늘 겪은 일 중 가장 기억에 남는 순간을 조금 더 자세히 표현해보도록 다정한 질문을 건네줘.'
  },
  {
    id: 'f7',
    name: '자유 글쓰기',
    promptTemplate: '학생이 형식에 얽매이지 않고 자유롭게 쓴 글이야. 학생의 자유로운 상상력과 표현력을 마음껏 칭찬해주고, 글을 쓰면서 어떤 기분이었는지 물어봐주며 글쓰기 자체에 흥미와 즐거움을 느끼도록 마음껏 격려해줘.'
  }
];

const INITIAL_WRITINGS = [];

// --- Firebase Global Init ---
let app, auth, db;
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

try {
  const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : null;
  if (firebaseConfig) {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
  }
} catch (e) {
  console.error("Firebase init error:", e);
}

// --- API Helper ---
const fetchAiFeedback = async (studentText, teacherPrompt) => {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`;
  
  const systemInstruction = `너는 초중등 학생의 글쓰기를 지도하는 따뜻하고 다정한 선생님이야. 항상 학생을 존중하고 긍정적인 언어를 사용해. 점수나 평가는 절대 하지 마.`;
  const fullPrompt = `교사의 지침:\n${teacherPrompt}\n\n학생의 글:\n${studentText}\n\n위 교사의 지침에 따라 학생의 글에 대해 3~4문장으로 다정하게 피드백을 해줘.`;

  const payload = {
    contents: [{ parts: [{ text: fullPrompt }] }],
    systemInstruction: { parts: [{ text: systemInstruction }] }
  };

  const delay = (ms) => new Promise(res => setTimeout(res, ms));
  const retries = [1000, 2000, 4000, 8000, 16000];

  for (let i = 0; i < retries.length; i++) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error('API Error');
      const data = await response.json();
      return data.candidates?.[0]?.content?.parts?.[0]?.text || "피드백을 생성할 수 없습니다.";
    } catch (error) {
      if (i === retries.length - 1) return "현재 AI 선생님이 바쁜 것 같아요. 나중에 다시 시도해주세요.";
      await delay(retries[i]);
    }
  }
};

// --- Main App Component ---
export default function App() {
  // State
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [isDbLoaded, setIsDbLoaded] = useState(false);
  const [classes, setClasses] = useState([]);
  const [currentUser, setCurrentUser] = useState(() => JSON.parse(localStorage.getItem('grow_user')) || null);
  const [customFormats, setCustomFormats] = useState([]);
  const [writings, setWritings] = useState([]);
  const [currentView, setCurrentView] = useState('dashboard'); // 'login', 'dashboard', 'write', 'read', 'teacher'
  const [selectedWritingId, setSelectedWritingId] = useState(null);

  // Firebase Init & Auth
  useEffect(() => {
    if (!auth) return;

    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (err) {
        console.error("Auth error:", err);
      }
    };
    initAuth();

    const unsubscribe = onAuthStateChanged(auth, setFirebaseUser);
    return () => unsubscribe();
  }, []);

  // Firestore Listeners
  useEffect(() => {
    if (!firebaseUser || !db) return;
    
    const publicDataRef = (colName) => collection(db, 'artifacts', appId, 'public', 'data', colName);

    const unsubClasses = onSnapshot(publicDataRef('classes'), (snap) => {
      setClasses(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, console.error);

    const unsubFormats = onSnapshot(publicDataRef('formats'), (snap) => {
      setCustomFormats(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, console.error);

    const unsubWritings = onSnapshot(publicDataRef('writings'), (snap) => {
      setWritings(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setIsDbLoaded(true);
    }, console.error);

    return () => { unsubClasses(); unsubFormats(); unsubWritings(); };
  }, [firebaseUser]);

  const formats = [...DEFAULT_FORMATS, ...customFormats];

  // Sync User to LocalStorage
  useEffect(() => {
    if (currentUser) {
      localStorage.setItem('grow_user', JSON.stringify(currentUser));
    } else {
      localStorage.removeItem('grow_user');
    }
  }, [currentUser]);

  // Inject Custom Font (Nanum Myeongjo)
  useEffect(() => {
    const style = document.createElement('style');
    style.innerHTML = `
      @import url('https://fonts.googleapis.com/css2?family=Nanum+Myeongjo:wght@400;700&family=Nanum+Gothic:wght@400;700&display=swap');
      .font-serif { font-family: 'Nanum Myeongjo', serif; }
      .font-sans { font-family: 'Nanum Gothic', sans-serif; }
      @media print {
        @page { margin: 2cm; }
        body { background: white; }
        .print-hide { display: none !important; }
        .print-only { display: block !important; }
      }
    `;
    document.head.appendChild(style);
    return () => document.head.removeChild(style);
  }, []);

  if (!isDbLoaded && firebaseUser) {
    return <div className="min-h-screen flex items-center justify-center bg-[#FDFBF7] text-[#4A6B47] font-bold">🌱 우리 반 데이터를 불러오는 중입니다...</div>;
  }

  if (!currentUser) {
    return <LoginView 
      classes={classes}
      onLogin={async (user, newPassword) => { 
        if (newPassword && db) {
          // 새 학급 개설 (선생님)
          const newClass = { className: user.className, password: newPassword, teacherName: user.name };
          await setDoc(doc(collection(db, 'artifacts', appId, 'public', 'data', 'classes')), newClass);
        }
        setCurrentUser(user); 
        setCurrentView('dashboard'); 
      }} 
    />;
  }

  // 현재 로그인한 학급의 데이터만 필터링 (선생님/학생 공통)
  const classWritings = writings.filter(w => !w.className || w.className === currentUser.className);
  const classFormats = formats.filter(f => !f.className || f.className === currentUser.className);

  return (
    <div className="min-h-screen bg-[#FDFBF7] font-sans text-gray-800 flex print:bg-white">
      {/* Sidebar - Hidden on Print */}
      <aside className="w-64 bg-[#Eef3Ea] border-r border-[#d4e3cc] flex flex-col print-hide">
        <div className="p-6">
          <h1 className="text-xl font-bold text-[#4A6B47] flex items-center gap-2">
            <span className="text-2xl">🌱</span> 나의 글 자람터
          </h1>
          <p className="text-sm mt-2 text-[#5c8058]">
            {currentUser.role === 'teacher' ? `${currentUser.className} 선생님` : `${currentUser.className} ${currentUser.name} 학생`}
          </p>
        </div>

        <nav className="flex-1 px-4 space-y-2">
          <button 
            onClick={() => setCurrentView('dashboard')}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-colors ${currentView === 'dashboard' ? 'bg-[#4A6B47] text-white' : 'hover:bg-[#d4e3cc] text-[#4A6B47]'}`}
          >
            📊 대시보드
          </button>

          {currentUser.role === 'student' && (
            <button 
              onClick={() => setCurrentView('write')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-colors ${currentView === 'write' ? 'bg-[#4A6B47] text-white' : 'hover:bg-[#d4e3cc] text-[#4A6B47]'}`}
            >
              🖋️ 새 글 쓰기
            </button>
          )}

          {currentUser.role === 'teacher' && (
            <button 
              onClick={() => setCurrentView('teacher')}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-colors ${currentView === 'teacher' ? 'bg-[#4A6B47] text-white' : 'hover:bg-[#d4e3cc] text-[#4A6B47]'}`}
            >
              ⚙️ 글 형식 및 AI 설정
            </button>
          )}
        </nav>

        <div className="p-4 border-t border-[#d4e3cc]">
          <button 
            onClick={() => setCurrentUser(null)}
            className="w-full flex items-center gap-3 px-4 py-2 text-sm text-gray-600 hover:text-gray-900 transition-colors"
          >
            🚪 로그아웃
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col h-screen overflow-hidden print:h-auto print:overflow-visible">
        {currentView === 'dashboard' && (
          <DashboardView 
            currentUser={currentUser} 
            writings={classWritings} 
            onRead={(id) => { setSelectedWritingId(id); setCurrentView('read'); }}
          />
        )}
        {currentView === 'write' && (
          <WriteView 
            formats={classFormats} 
            onSave={async (newWriting) => { 
              if (db) {
                const writingRef = doc(collection(db, 'artifacts', appId, 'public', 'data', 'writings'));
                await setDoc(writingRef, { ...newWriting, id: writingRef.id, author: currentUser.name, date: new Date().toISOString(), className: currentUser.className });
              }
              setCurrentView('dashboard');
            }} 
          />
        )}
        {currentView === 'read' && (
          <ReadView 
            writing={writings.find(w => w.id === selectedWritingId)} 
            onBack={() => setCurrentView('dashboard')}
          />
        )}
        {currentView === 'teacher' && (
          <TeacherSettingsView 
            formats={formats} 
            onAddFormat={async (newFormat) => {
              if (db) {
                const formatRef = doc(collection(db, 'artifacts', appId, 'public', 'data', 'formats'));
                await setDoc(formatRef, { ...newFormat, id: formatRef.id });
              }
            }}
            onDeleteFormat={async (id) => {
              if (db) {
                await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'formats', id));
              }
            }}
            currentUser={currentUser}
          />
        )}
      </main>
    </div>
  );
}

// --- Sub Views ---

function LoginView({ onLogin, classes }) {
  const [className, setClassName] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('student'); // 'student' or 'teacher'
  const [error, setError] = useState('');

  const handleLogin = (e) => {
    e.preventDefault();
    if (!className.trim() || !name.trim() || !password.trim()) { 
      setError('학급 이름, 이름, 비밀번호를 모두 입력해주세요.'); 
      return; 
    }

    const existingClass = classes.find(c => c.className === className.trim());

    if (role === 'teacher') {
      if (existingClass) {
        if (existingClass.password !== password) {
          setError('해당 학급의 비밀번호가 일치하지 않습니다.'); return;
        }
        onLogin({ name: name.trim(), role, className: className.trim() }, null);
      } else {
        // 학급이 없으면 선생님 권한으로 새로 생성
        onLogin({ name: name.trim(), role, className: className.trim() }, password);
      }
    } else {
      if (!existingClass) {
        setError('존재하지 않는 학급입니다. 선생님께 학급 이름을 확인해주세요.'); return;
      }
      if (existingClass.password !== password) {
        setError('학급 비밀번호가 일치하지 않습니다.'); return;
      }
      onLogin({ name: name.trim(), role, className: className.trim() }, null);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#Eef3Ea]">
      <div className="bg-white p-10 rounded-3xl shadow-xl w-full max-w-md text-center">
        <div className="text-5xl mb-4">🌱</div>
        <h1 className="text-2xl font-bold text-[#4A6B47] mb-2 font-serif">나의 글 자람터</h1>
        <p className="text-gray-500 mb-8 text-sm">따뜻한 마음이 자라나는 우리 반 글쓰기 공간</p>

        <form onSubmit={handleLogin} className="space-y-4 text-left">
          <div className="flex bg-gray-100 rounded-lg p-1 mb-4">
            <button type="button" onClick={() => setRole('student')} className={`flex-1 py-2 text-sm rounded-md transition-all ${role === 'student' ? 'bg-white shadow text-[#4A6B47] font-bold' : 'text-gray-500'}`}>학생</button>
            <button type="button" onClick={() => setRole('teacher')} className={`flex-1 py-2 text-sm rounded-md transition-all ${role === 'teacher' ? 'bg-white shadow text-[#4A6B47] font-bold' : 'text-gray-500'}`}>선생님</button>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">학급 이름</label>
            <input 
              type="text" 
              value={className} 
              onChange={(e) => setClassName(e.target.value)}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-[#4A6B47] focus:outline-none bg-gray-50"
              placeholder="예: 4학년 2반, 햇살반"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{role === 'student' ? '내 이름' : '선생님 이름'}</label>
            <input 
              type="text" 
              value={name} 
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-[#4A6B47] focus:outline-none bg-gray-50"
              placeholder={role === 'student' ? "내 이름 입력" : "선생님 이름 입력"}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {role === 'teacher' ? '학급 비밀번호 (새 학급은 자동 개설)' : '학급 비밀번호'}
            </label>
            <input 
              type="password" 
              value={password} 
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-[#4A6B47] focus:outline-none bg-gray-50"
              placeholder={role === 'teacher' ? "사용할 비밀번호 입력" : "선생님이 알려주신 비밀번호"}
            />
          </div>

          {error && <p className="text-red-500 text-sm flex items-center gap-1">⚠️ {error}</p>}

          <button type="submit" className="w-full bg-[#4A6B47] text-white py-3 rounded-xl font-bold hover:bg-[#3d593b] transition-colors mt-6">
            {role === 'teacher' ? '학급 개설 / 입장하기' : '자람터 입장하기'}
          </button>
        </form>
      </div>
    </div>
  );
}

function DashboardView({ currentUser, writings, onRead }) {
  // Filter writings for student, show all for teacher
  const myWritings = currentUser.role === 'student' ? writings.filter(w => w.author === currentUser.name) : writings;
  
  // Sort descending by date
  const sortedWritings = [...myWritings].sort((a, b) => new Date(b.date) - new Date(a.date));

  // Stats calculation
  const totalWritings = myWritings.length;
  const totalSentences = myWritings.reduce((acc, curr) => acc + (curr.content.split(/[.?!]+/).length - 1 || 0), 0);
  
  // Calculate most used word (very simple logic)
  const getMostUsedWord = () => {
    if (myWritings.length === 0) return "-";
    const words = myWritings.map(w => w.content).join(' ').split(/\s+/);
    const wordCounts = {};
    let maxWord = "-";
    let maxCount = 0;
    
    words.forEach(word => {
      const cleanWord = word.replace(/[^가-힣a-zA-Z]/g, '');
      if (cleanWord.length > 1) { // Ignore 1 letter words
        wordCounts[cleanWord] = (wordCounts[cleanWord] || 0) + 1;
        if (wordCounts[cleanWord] > maxCount) {
          maxCount = wordCounts[cleanWord];
          maxWord = cleanWord;
        }
      }
    });
    return maxWord;
  };

  return (
    <div className="flex-1 overflow-y-auto p-8 lg:px-16 print-hide">
      <header className="mb-10">
        <h2 className="text-3xl font-serif font-bold text-gray-800 mb-2">
          {currentUser.role === 'teacher' ? `${currentUser.className} 전체 성장 기록` : '나의 성장 대시보드'}
        </h2>
        <p className="text-gray-500">지금까지 쌓아온 소중한 글들을 확인해보세요.</p>
      </header>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-500 flex items-center justify-center text-xl">📝</div>
          <div>
            <p className="text-sm text-gray-500">작성한 글 수</p>
            <p className="text-2xl font-bold">{totalWritings}편</p>
          </div>
        </div>
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-green-50 text-green-500 flex items-center justify-center text-xl">🌱</div>
          <div>
            <p className="text-sm text-gray-500">자라난 문장들</p>
            <p className="text-2xl font-bold">{totalSentences}문장</p>
          </div>
        </div>
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-orange-50 text-orange-500 flex items-center justify-center text-xl">💡</div>
          <div>
            <p className="text-sm text-gray-500">가장 많이 쓴 단어</p>
            <p className="text-2xl font-bold">"{getMostUsedWord()}"</p>
          </div>
        </div>
      </div>

      {/* Timeline */}
      <div>
        <h3 className="text-xl font-bold mb-6 flex items-center gap-2 text-[#4A6B47]">
          📖 글쓰기 타임라인
        </h3>
        
        {sortedWritings.length === 0 ? (
          <div className="text-center py-20 bg-white rounded-2xl border border-dashed border-gray-300">
            <p className="text-gray-500 mb-4">아직 작성된 글이 없어요.</p>
          </div>
        ) : (
          <div className="relative border-l-2 border-[#d4e3cc] ml-4 pl-8 space-y-8">
            {sortedWritings.map((writing) => (
              <div key={writing.id} className="relative group cursor-pointer" onClick={() => onRead(writing.id)}>
                <div className="absolute -left-[41px] top-1 w-5 h-5 rounded-full bg-[#4A6B47] border-4 border-[#FDFBF7] group-hover:scale-125 transition-transform"></div>
                <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 group-hover:shadow-md transition-shadow">
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <span className="text-xs font-bold text-[#4A6B47] bg-[#eef3ea] px-2 py-1 rounded-md mb-2 inline-block">
                        {writing.formatName || '일반 글'}
                      </span>
                      <h4 className="text-lg font-bold font-serif">{writing.title}</h4>
                    </div>
                    <span className="text-sm text-gray-400">
                      {new Date(writing.date).toLocaleDateString('ko-KR')}
                    </span>
                  </div>
                  {currentUser.role === 'teacher' && (
                    <p className="text-sm text-gray-500 mb-3 font-medium">작성자: {writing.author}</p>
                  )}
                  <p className="text-gray-600 line-clamp-2 mt-2 leading-relaxed">
                    {writing.content}
                  </p>
                  {writing.aiFeedback && (
                    <div className="mt-4 flex items-center gap-2 text-sm text-[#4A6B47] bg-green-50 px-3 py-2 rounded-lg">
                      ✨ AI 선생님의 피드백이 있어요
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function WriteView({ formats, onSave }) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [selectedFormatId, setSelectedFormatId] = useState(formats[0]?.id);
  const [aiFeedback, setAiFeedback] = useState(null);
  const [isGettingFeedback, setIsGettingFeedback] = useState(false);

  const handleGetFeedback = async () => {
    if (content.length < 10) {
      alert("글을 조금 더 작성한 후 피드백을 받아보세요! (10자 이상)");
      return;
    }
    setIsGettingFeedback(true);
    const format = formats.find(f => f.id === selectedFormatId);
    const prompt = format ? format.promptTemplate : "따뜻하게 칭찬해줘.";
    const feedback = await fetchAiFeedback(content, prompt);
    setAiFeedback(feedback);
    setIsGettingFeedback(false);
  };

  const handleSave = () => {
    if (!title.trim() || !content.trim()) {
      alert("제목과 내용을 모두 입력해주세요.");
      return;
    }
    const format = formats.find(f => f.id === selectedFormatId);
    onSave({
      title,
      content,
      formatId: selectedFormatId,
      formatName: format?.name,
      aiFeedback
    });
  };

  return (
    <div className="flex-1 overflow-y-auto p-8 lg:px-32 bg-[#FDFBF7] print-hide">
      <div className="max-w-3xl mx-auto">
        {/* Editor Controls */}
        <div className="flex justify-between items-center mb-8">
          <div className="flex items-center gap-3">
            <label className="text-sm font-bold text-gray-500">글 형식 선택:</label>
            <select 
              value={selectedFormatId} 
              onChange={(e) => setSelectedFormatId(e.target.value)}
              className="px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#4A6B47]"
            >
              {formats.map(f => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          </div>
          <button 
            onClick={handleSave}
            className="bg-[#4A6B47] text-white px-6 py-2 rounded-xl font-bold hover:bg-[#3d593b] transition-colors flex items-center gap-2"
          >
            ✅ 다 썼어요 (저장)
          </button>
        </div>

        {/* Paper Container */}
        <div className="bg-white rounded-t-xl shadow-sm border border-gray-200 p-8 min-h-[500px] flex flex-col relative">
          <input 
            type="text" 
            placeholder="제목을 입력하세요" 
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full text-3xl font-serif font-bold text-gray-800 placeholder-gray-300 border-b border-gray-100 pb-4 focus:outline-none focus:border-[#d4e3cc] transition-colors bg-transparent"
          />
          <textarea 
            placeholder="여기에 자유롭게 생각을 적어보세요..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full flex-1 mt-6 resize-none font-serif text-lg leading-loose text-gray-700 placeholder-gray-300 focus:outline-none bg-transparent"
          ></textarea>
        </div>

        {/* AI Feedback Section */}
        <div className="bg-[#f8fcf6] border-x border-b border-gray-200 rounded-b-xl p-6">
          {!aiFeedback && !isGettingFeedback && (
             <button 
             onClick={handleGetFeedback}
             className="text-[#4A6B47] flex items-center gap-2 text-sm font-bold hover:underline"
           >
             ✨ 작성 중에 AI 선생님의 조언 듣기
           </button>
          )}

          {isGettingFeedback && (
            <div className="flex items-center gap-3 text-gray-500 text-sm">
              <span className="animate-pulse">✨ AI 선생님이 글을 꼼꼼히 읽고 있어요...</span>
            </div>
          )}

          {aiFeedback && (
            <div className="bg-white p-4 rounded-xl border border-green-100 shadow-sm relative">
              <h4 className="text-sm font-bold text-[#4A6B47] mb-2 flex items-center gap-2">
                ✨ AI 선생님의 따뜻한 조언
              </h4>
              <p className="text-gray-700 text-sm leading-relaxed whitespace-pre-wrap">{aiFeedback}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ReadView({ writing, onBack }) {
  if (!writing) return null;

  return (
    <div className="flex-1 overflow-y-auto p-8 lg:px-32 bg-[#FDFBF7] print:p-0 print:m-0">
      <div className="max-w-3xl mx-auto print:max-w-none">
        
        <div className="flex justify-between items-center mb-8 print-hide">
          <button 
            onClick={onBack}
            className="text-gray-500 hover:text-gray-900 flex items-center gap-1 transition-colors"
          >
            ⬅️ 목록으로
          </button>
          <button 
            onClick={() => window.print()}
            className="bg-white border border-gray-200 text-gray-700 px-4 py-2 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors flex items-center gap-2 shadow-sm"
          >
            🖨️ PDF 저장 (인쇄)
          </button>
        </div>

        {/* Document Content for Print & View */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-12 min-h-[600px] print:shadow-none print:border-none print:p-0">
          <div className="text-center mb-12">
            <span className="text-sm font-bold text-[#4A6B47] mb-4 inline-block print:text-gray-500">
              {writing.formatName || '일반 글'}
            </span>
            <h1 className="text-4xl font-serif font-bold text-gray-900 mb-6">{writing.title}</h1>
            <div className="text-gray-500 flex justify-center items-center gap-4 text-sm">
              <span>작성자: {writing.author}</span>
              <span>•</span>
              <span>{new Date(writing.date).toLocaleDateString('ko-KR')}</span>
            </div>
          </div>

          <div className="font-serif text-lg leading-loose text-gray-800 whitespace-pre-wrap mb-16">
            {writing.content}
          </div>

          {writing.aiFeedback && (
            <div className="mt-12 bg-[#f8fcf6] p-6 rounded-2xl border border-green-100 print:bg-gray-50 print:border-gray-200">
              <h4 className="text-sm font-bold text-[#4A6B47] mb-3 flex items-center gap-2 print:text-gray-700">
                ✨ AI 선생님의 코멘트
              </h4>
              <p className="text-gray-700 leading-relaxed text-sm whitespace-pre-wrap">{writing.aiFeedback}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TeacherSettingsView({ formats, onAddFormat, onDeleteFormat, currentUser }) {
  const [newFormatName, setNewFormatName] = useState('');
  const [newFormatPrompt, setNewFormatPrompt] = useState('');

  // 현재 학급의 형식과 기본 형식만 모아서 보기
  const classFormats = formats.filter(f => !f.className || f.className === currentUser.className);

  const handleAddFormat = () => {
    if (!newFormatName.trim() || !newFormatPrompt.trim()) {
      alert("형식 이름과 AI 지침을 모두 입력해주세요.");
      return;
    }
    const newFormat = {
      name: newFormatName,
      promptTemplate: newFormatPrompt,
      className: currentUser.className // 생성된 반 귀속
    };
    onAddFormat(newFormat);
    setNewFormatName('');
    setNewFormatPrompt('');
  };

  const handleDelete = (id) => {
    const formatToDelete = formats.find(f => f.id === id);
    if (!formatToDelete || !formatToDelete.className) {
      alert("공통 기본 제공 형식은 삭제할 수 없습니다.");
      return;
    }
    if(confirm("이 글 형식을 삭제하시겠습니까?")) {
      onDeleteFormat(id);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-8 lg:px-16 print-hide">
      <header className="mb-10">
        <h2 className="text-3xl font-serif font-bold text-gray-800 mb-2">선생님 전용: AI 및 형식 설정</h2>
        <p className="text-gray-500">학생들이 글을 쓸 때 선택할 수 있는 형식과, 해당 형식에 대한 AI 피드백 성향을 직접 커스텀해보세요.</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
        {/* Current Formats */}
        <div>
          <h3 className="text-lg font-bold mb-4">현재 등록된 글 형식</h3>
          <div className="space-y-4">
            {classFormats.map(format => (
              <div key={format.id} className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
                <div className="flex justify-between items-start mb-2">
                  <h4 className="font-bold text-[#4A6B47]">
                    {format.name}
                    {!format.className && <span className="ml-2 text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full font-normal">기본</span>}
                  </h4>
                  {format.className && (
                    <button onClick={() => handleDelete(format.id)} className="text-red-400 text-sm hover:text-red-600">삭제</button>
                  )}
                </div>
                <p className="text-sm text-gray-600 bg-gray-50 p-3 rounded-lg leading-relaxed">
                  <span className="font-bold text-gray-500 block mb-1 text-xs">AI 피드백 프롬프트 (지침):</span>
                  {format.promptTemplate}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Add New Format */}
        <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm h-fit">
          <h3 className="text-lg font-bold mb-4 border-b pb-4">새 글 형식 추가 (AI 학습시키기)</h3>
          
          <div className="space-y-5">
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-2">형식 이름</label>
              <input 
                type="text" 
                value={newFormatName}
                onChange={(e) => setNewFormatName(e.target.value)}
                placeholder="예: 체험학습 보고서, 칭찬 릴레이" 
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#4A6B47] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 mb-2 flex items-center gap-2">
                AI 피드백 지침 설정 (프롬프트)
              </label>
              <p className="text-xs text-gray-500 mb-2">이 형식으로 글을 썼을 때, AI가 어떤 방향으로 피드백을 주면 좋을지 적어주세요. 교사로서 학생에게 지도하고 싶은 방향을 문장으로 적으면 AI가 이를 학습하여 피드백합니다.</p>
              <textarea 
                value={newFormatPrompt}
                onChange={(e) => setNewFormatPrompt(e.target.value)}
                placeholder="예: 체험학습에서 가장 기억에 남는 장면에 대해 칭찬하고, 그 장면을 오감(시각, 청각 등)을 활용해 더 생생하게 표현해보라고 권유해줘." 
                className="w-full px-4 py-3 border border-gray-300 rounded-lg h-32 resize-none focus:ring-2 focus:ring-[#4A6B47] focus:outline-none"
              ></textarea>
            </div>

            <button 
              onClick={handleAddFormat}
              className="w-full bg-[#4A6B47] text-white py-3 rounded-lg font-bold hover:bg-[#3d593b] transition-colors"
            >
              새 형식 추가 및 AI 적용
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}