import type { PathL1, TargetCefrLevel } from './path/storage';
import type { ScenarioTopic } from '../content/scenarios/types';

export type { PathL1 };

function ruPlural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod100 >= 11 && mod100 <= 19) return `${count} ${many}`;
  if (mod10 === 1) return `${count} ${one}`;
  if (mod10 >= 2 && mod10 <= 4) return `${count} ${few}`;
  return `${count} ${many}`;
}

export interface AppMessages {
  common: {
    back: string;
    close: string;
    clear: string;
    save: string;
    next: string;
    listen: string;
    skip: string;
    profile: string;
    signOut: string;
    signIn: string;
    on: string;
    off: string;
  };
  topics: Record<ScenarioTopic, string>;
  modules: {
    jobbintervju: string;
    pensum: string;
    custom: string;
  };
  pathHome: {
    greeting: string;
    greetingNamed: (name: string) => string;
    title: string;
    resumeTitle: string;
    resumeBody: string;
    resumeStart: string;
    resumeDismiss: string;
    limitTitle: string;
    limitBody: string;
    practiceHeading: string;
    startPractice: string;
    topicPrefix: (title: string) => string;
    changeTopic: string;
    wordsHeading: string;
    wordsToday: (count: number) => string;
    wordsKnown: (count: number) => string;
    repeatWords: string;
    myPathPrefix: (transition: string) => string;
    progressLabel: string;
    daysUntilExam: (days: number) => string;
    editDate: string;
    setDate: string;
    dateSheetTitle: string;
    dateSheetField: (placeholder: string) => string;
    transition: (level: TargetCefrLevel) => string;
  };
  firstRun: {
    progressStep: (step: number, total: number) => string;
    greeting: string;
    step1Title: string;
    step1GroupLabel: string;
    step2Title: string;
    step2LevelLabel: string;
    step2LevelGroupLabel: string;
    step2DateLabel: (placeholder: string) => string;
    step2Unknown: string;
    step3Title: string;
    questionCounter: (index: number, total: number) => string;
    speak: string;
    done: string;
    answerLabel: string;
    evaluating: string;
    submit: string;
    writeAnswer: string;
    feedbackRegionLabel: string;
    coachDownTitle: string;
    coachDownBody: string;
    step4Title: string;
    step4Subtitle: string;
    allOk: string;
    someOk: (count: number, total: number) => string;
    errorsReviewed: string;
    savedForReview: string;
    goHome: string;
  };
  practice: {
    pageTitle: string;
    coachUnavailable: string;
    noSpeechSupport: string;
    noMicPermission: string;
    emptyHistory: string;
    selectTopicLabel: string;
    modeStudy: string;
    modeExam: string;
    examPart1: string;
    examPart2: string;
    examPart3: string;
    examPartOther: (part: number) => string;
    examPartTransition: (partName: string) => string;
    timerLabel: string;
    noraThinking: string;
    noraListening: string;
    noraSpeaking: string;
    noraIdle: string;
    micThinking: string;
    micDone: string;
    micSpeak: string;
    retry: string;
    limitTitle: string;
    limitBody: (limit: number) => string;
    limitDismiss: string;
    examinerRegion: string;
    examinerBadge: string;
    exampleAnswer: string;
    translationUnavailable: string;
    translation: string;
    history: string;
    learnerRegion: string;
    answerLabel: string;
    answerPlaceholder: string;
    send: string;
    writeAnswer: string;
    newMessages: string;
    historyTitle: string;
    closeHistory: string;
    senderYou: string;
  };
  feedback: {
    regionLabel: string;
    okTitle: string;
    errorsTitle: string;
    listenFix: string;
    listenBetter: string;
    why: string;
    moreErrors: (count: number) => string;
    betterVersion: string;
    repeatPhrase: string;
  };
  result: {
    partLabel: (part: number) => string;
    headerTitle: (topicName: string) => string;
    headingPart: (part: number) => string;
    headingDefault: string;
    criteriaHeading: string;
    scoreUttale: string;
    scoreOrdforrad: string;
    scoreGrammatikk: string;
    scoreSamhandling: string;
    tooFewAnswers: string;
    estimateNote: string;
    improvementsHeading: string;
    wordsHeading: string;
    wordAddedAria: (word: string) => string;
    wordAddAria: (word: string) => string;
    added: string;
    add: string;
    actionsLabel: string;
    goHome: string;
    tryAgain: string;
    downloadReport: string;
  };
  topicSheet: {
    title: string;
    topicsListLabel: string;
    scenarioCount: (count: number) => string;
    customTopic: string;
    customLabel: string;
    customPlaceholder: string;
    customPrivacyNote: string;
    customApply: string;
    practiceMode: string;
    finishPart: string;
    finishPractice: string;
  };
  words: {
    wordsTitle: string;
    cardCounter: (current: number, total: number) => string;
    sessionComplete: string;
    emptyBody: string;
    summaryTitle: string;
    summaryLine: (
      newCount: number,
      reviewedCount: number,
      contextCount: number,
      knownCount: number,
      totalCount: number
    ) => string;
    backHome: string;
    myPath: string;
    stageBadge: (stage: number, level: string) => string;
    listen: string;
    meaning: string;
    example: string;
    recallMeaning: string;
    showAnswer: string;
    answer: string;
    rateAnswerLabel: string;
    gradeAgain: string;
    gradeHard: string;
    gradeGood: string;
    gradeEasy: string;
    writeNorwegianPrompt: string;
    hintPrefix: (hint: string) => string;
    inputWordAria: string;
    inputWordPlaceholder: string;
    check: string;
    correctAnswer: (expected: string) => string;
    rightAnswerWas: (expected: string) => string;
    clozePrompt: (translation: string) => string;
    inputFormAria: string;
    inputFormPlaceholder: string;
    requiredForm: (expected: string) => string;
    listenSentence: string;
    savedHeading: string;
    savedEmpty: string;
  };
  profile: {
    title: string;
    langLevelGroup: string;
    explanationLang: string;
    targetLevel: string;
    examDateLabel: (placeholder: string) => string;
    practiceGroup: string;
    autoSendLabel: string;
    voiceGroup: string;
    examinerVoice: string;
    noVoiceFound: string;
    searchingVoices: string;
    testVoice: string;
    speechTempo: string;
    subtitlesLabel: string;
    appearanceGroup: string;
    textSize: string;
    sizeSm: string;
    sizeMd: string;
    sizeLg: string;
    contrastLabel: string;
    themeLabel: string;
    themeLight: string;
    themeDark: string;
    themeSystem: string;
    accountGroup: string;
    emailLabel: string;
    notSignedIn: string;
    guestMode: string;
    deleteSoon: string;
  };
}

const MESSAGES_RU: AppMessages = {
  common: {
    back: 'Назад',
    close: 'Закрыть',
    clear: 'Очистить',
    save: 'Сохранить',
    next: 'Дальше',
    listen: 'Слушать',
    skip: 'Пропустить',
    profile: 'Профиль',
    signOut: 'Выйти',
    signIn: 'Войти',
    on: 'Вкл',
    off: 'Выкл'
  },
  topics: {
    arbeid: 'Работа',
    bolig: 'Жильё',
    helse: 'Врач',
    familie: 'Семья',
    handel: 'Магазин',
    transport: 'Транспорт',
    fritid: 'Свободное время'
  },
  modules: {
    jobbintervju: 'Собеседование',
    pensum: 'Пенсум',
    custom: 'Своя тема'
  },
  pathHome: {
    greeting: 'Здравствуйте',
    greetingNamed: (name) => `Здравствуйте, ${name}`,
    title: 'Сегодня: 10 минут практики',
    resumeTitle: 'Пройти знакомство',
    resumeBody: 'Короткая практика на 3 минуты, чтобы оценить ваш текущий уровень.',
    resumeStart: 'Пройти знакомство',
    resumeDismiss: 'Скрыть',
    limitTitle: 'На сегодня бесплатные ответы закончились',
    limitBody: 'Лимит бесплатного плана — 20 в день, завтра снова доступно.',
    practiceHeading: 'Практика',
    startPractice: 'Начать практику',
    topicPrefix: (title) => `Тема: ${title}`,
    changeTopic: 'Изменить',
    wordsHeading: 'Слова',
    wordsToday: (count) => `Слова на сегодня: ${count}`,
    wordsKnown: (count) => `Знаю: ${count}`,
    repeatWords: 'Повторить',
    myPathPrefix: (transition) => `Мой путь: ${transition}`,
    progressLabel: 'Прогресс уровня',
    daysUntilExam: (days) => `До экзамена ${ruPlural(days, 'день', 'дня', 'дней')}`,
    editDate: 'Изменить дату',
    setDate: 'Задать дату экзамена',
    dateSheetTitle: 'Дата экзамена',
    dateSheetField: (placeholder) => `Дата экзамена (${placeholder})`,
    transition: (level) => {
      if (level === 'A2') return 'Начальный → A2';
      if (level === 'B2') return 'B1 → B2';
      return 'A2 → B1';
    }
  },
  firstRun: {
    progressStep: (step, total) => `${step} из ${total}`,
    greeting: 'Привет, я Нора. Три коротких вопроса, и начнём.',
    step1Title: 'На каком языке объяснять?',
    step1GroupLabel: 'Язык объяснений',
    step2Title: 'Цель и дата экзамена',
    step2LevelLabel: 'Какой уровень нужен?',
    step2LevelGroupLabel: 'Целевой уровень',
    step2DateLabel: (placeholder) => `Дата экзамена (${placeholder})`,
    step2Unknown: 'Пока не знаю',
    step3Title: 'Знакомство',
    questionCounter: (index, total) => `Вопрос ${index} из ${total}`,
    speak: 'Говорить',
    done: 'Готово',
    answerLabel: 'Ваш ответ',
    evaluating: 'Проверяем...',
    submit: 'Ответить',
    writeAnswer: 'Написать ответ',
    feedbackRegionLabel: 'Разбор ответа',
    coachDownTitle: 'Ответ принят',
    coachDownBody: 'Ответ принят. Разбор покажем, когда сервис проверки будет доступен.',
    step4Title: 'Отличное начало!',
    step4Subtitle: 'Вы сказали три фразы',
    allOk: 'Все 3 ответа приняты без замечаний',
    someOk: (count, total) => `${count} из ${total} ответов приняты без замечаний`,
    errorsReviewed: 'Ошибки разобраны, вы готовы к практике',
    savedForReview: 'Ответы сохранены для проверки',
    goHome: 'Перейти на главную'
  },
  practice: {
    pageTitle: 'Практика',
    coachUnavailable: 'Не получилось получить ответ. Ваш ответ сохранён.',
    noSpeechSupport:
      'Распознавание речи не поддерживается в этом браузере. Вы можете отвечать текстом.',
    noMicPermission:
      'Доступ к микрофону заблокирован. Разрешите его в настройках браузера.',
    emptyHistory: 'История диалога пуста.',
    selectTopicLabel: 'Выбор темы',
    modeStudy: 'Учёба',
    modeExam: 'Экзамен',
    examPart1: 'Часть 1. Расскажите о себе',
    examPart2: 'Часть 2. Опишите картинку',
    examPart3: 'Часть 3. Разговор',
    examPartOther: (part) => `Часть ${part}`,
    examPartTransition: (partName) => `Переход: ${partName}`,
    timerLabel: 'Таймер',
    noraThinking: 'Нора: думает…',
    noraListening: 'Нора: слушает',
    noraSpeaking: 'Нора: говорит',
    noraIdle: 'Нора',
    micThinking: 'Думаю…',
    micDone: 'Готово',
    micSpeak: 'Говорить',
    retry: 'Повторить',
    limitTitle: 'На сегодня бесплатные ответы закончились',
    limitBody: (limit) =>
      `Лимит бесплатных ответов — ${limit} в день. Завтра лимит обновится.`,
    limitDismiss: 'Понятно',
    examinerRegion: 'Реплика экзаменатора',
    examinerBadge: 'Экзаменатор',
    exampleAnswer: 'Пример ответа',
    translationUnavailable: 'Перевод недоступен',
    translation: 'Перевод',
    history: 'История',
    learnerRegion: 'Ваш ответ',
    answerLabel: 'Ваш ответ',
    answerPlaceholder: 'Напишите ответ на норвежском...',
    send: 'Отправить',
    writeAnswer: 'Написать ответ',
    newMessages: 'Новые сообщения',
    historyTitle: 'История диалога',
    closeHistory: 'Закрыть историю',
    senderYou: 'Вы'
  },
  feedback: {
    regionLabel: 'Разбор ответа',
    okTitle: 'Хорошо!',
    errorsTitle: 'Разбор ответа',
    listenFix: 'Слушать исправление',
    listenBetter: 'Слушать лучший вариант',
    why: 'Почему?',
    moreErrors: (count) => `Ещё ${ruPlural(count, 'замечание', 'замечания', 'замечаний')}`,
    betterVersion: 'Как сказать лучше',
    repeatPhrase: 'Повторить фразу'
  },
  result: {
    partLabel: (part) => `Часть ${part}`,
    headerTitle: (topicName) => `Итог · ${topicName}`,
    headingPart: (part) => `Итог части ${part}`,
    headingDefault: 'Итог практики',
    criteriaHeading: 'Оценка по критериям HK-dir',
    scoreUttale: 'Произношение',
    scoreOrdforrad: 'Словарь',
    scoreGrammatikk: 'Грамматика',
    scoreSamhandling: 'Взаимодействие',
    tooFewAnswers: 'Слишком мало ответов для оценки',
    estimateNote: 'Оценка ориентировочная, это тренажёр, а не экзамен.',
    improvementsHeading: 'Что улучшить',
    wordsHeading: 'Слова для повторения',
    wordAddedAria: (word) => `Слово «${word}» добавлено в словарь`,
    wordAddAria: (word) => `Добавить слово «${word}» в словарь`,
    added: 'Добавлено',
    add: 'Добавить',
    actionsLabel: 'Действия',
    goHome: 'На главную',
    tryAgain: 'Пройти ещё раз',
    downloadReport: 'Скачать отчёт'
  },
  topicSheet: {
    title: 'Выбор темы',
    topicsListLabel: 'Темы экзамена',
    scenarioCount: (count) => ruPlural(count, 'сценарий', 'сценария', 'сценариев'),
    customTopic: 'Своя тема',
    customLabel: 'Введите свой текст или описание вакансии',
    customPlaceholder: 'Вставьте текст на норвежском (до 4 000 знаков)...',
    customPrivacyNote: 'Текст останется в браузере и уйдёт только для ответа',
    customApply: 'Применить тему',
    practiceMode: 'Режим практики',
    finishPart: 'Завершить часть',
    finishPractice: 'Завершить практику'
  },
  words: {
    wordsTitle: 'Слова',
    cardCounter: (current, total) => `Карточка ${current} из ${total}`,
    sessionComplete: 'Сессия завершена',
    emptyBody: 'Слова сейчас проверяет преподаватель. Скоро они появятся здесь',
    summaryTitle: 'Итог на сегодня',
    summaryLine: (n, r, c, k, t) =>
      `Новых: ${n} · Повторено: ${r} · Дошли до контекста: ${c}. Вы знаете: ${k} из ${t}`,
    backHome: 'Вернуться на главную',
    myPath: 'Мой путь',
    stageBadge: (stage, level) => `Ступень ${stage} из 4 · ${level}`,
    listen: 'Прослушать',
    meaning: 'Значение',
    example: 'Пример',
    recallMeaning: 'Вспомните значение',
    showAnswer: 'Показать ответ',
    answer: 'Ответ',
    rateAnswerLabel: 'Оцените ответ',
    gradeAgain: 'Не вспомнил',
    gradeHard: 'Трудно',
    gradeGood: 'Нормально',
    gradeEasy: 'Легко',
    writeNorwegianPrompt: 'Напишите по-норвежски (существительные — с артиклем)',
    hintPrefix: (hint) => `Подсказка: ${hint}`,
    inputWordAria: 'Введите слово по-норвежски',
    inputWordPlaceholder: 'Напишите ответ...',
    check: 'Проверить',
    correctAnswer: (expected) => `Верно: ${expected}`,
    rightAnswerWas: (expected) => `Правильный ответ: ${expected}`,
    clozePrompt: (translation) => `Вставьте слово в точной грамматической форме (${translation})`,
    inputFormAria: 'Введите точную форму слова',
    inputFormPlaceholder: 'Точная форма...',
    requiredForm: (expected) => `Нужная форма: ${expected}`,
    listenSentence: 'Прослушать предложение',
    savedHeading: 'Мой словарь',
    savedEmpty: 'Сохранённых слов пока нет. В практике можно сохранять новые слова.'
  },
  profile: {
    title: 'Профиль и настройки',
    langLevelGroup: 'Язык и уровень',
    explanationLang: 'Язык объяснений',
    targetLevel: 'Целевой уровень',
    examDateLabel: (placeholder) => `Дата экзамена (${placeholder})`,
    practiceGroup: 'Практика',
    autoSendLabel: 'Отправлять сразу после «Готово»',
    voiceGroup: 'Голос',
    examinerVoice: 'Голос экзаменатора',
    noVoiceFound: 'Норвежский голос не найден на этом устройстве.',
    searchingVoices: 'Ищем голоса…',
    testVoice: 'Проверить голос',
    speechTempo: 'Темп речи экзаменатора',
    subtitlesLabel: 'Субтитры экзаменатора',
    appearanceGroup: 'Вид',
    textSize: 'Размер текста',
    sizeSm: 'Стандартный',
    sizeMd: 'Крупный',
    sizeLg: 'Очень крупный',
    contrastLabel: 'Повышенный контраст',
    themeLabel: 'Тема оформления',
    themeLight: 'Светлая',
    themeDark: 'Тёмная',
    themeSystem: 'Системная',
    accountGroup: 'Аккаунт',
    emailLabel: 'Электронная почта',
    notSignedIn: 'Не выполнен вход',
    guestMode: 'Гостевой режим',
    deleteSoon: 'Удалить аккаунт (Скоро)'
  }
};

const MESSAGES_UK: AppMessages = {
  common: {
    back: 'Назад',
    close: 'Закрити',
    clear: 'Очистити',
    save: 'Зберегти',
    next: 'Далі',
    listen: 'Слухати',
    skip: 'Пропустити',
    profile: 'Профіль',
    signOut: 'Вийти',
    signIn: 'Увійти',
    on: 'Увімк',
    off: 'Вимк'
  },
  topics: {
    arbeid: 'Робота',
    bolig: 'Житло',
    helse: 'Лікар',
    familie: 'Сім’я',
    handel: 'Магазин',
    transport: 'Транспорт',
    fritid: 'Вільний час'
  },
  modules: {
    jobbintervju: 'Співбесіда',
    pensum: 'Пенсум',
    custom: 'Своя тема'
  },
  pathHome: {
    greeting: 'Вітаю',
    greetingNamed: (name) => `Вітаю, ${name}`,
    title: 'Сьогодні: 10 хвилин практики',
    resumeTitle: 'Пройти знайомство',
    resumeBody: 'Коротка практика на 3 хвилини, щоб оцінити ваш поточний рівень.',
    resumeStart: 'Пройти знайомство',
    resumeDismiss: 'Сховати',
    limitTitle: 'На сьогодні безплатні відповіді закінчилися',
    limitBody: 'Ліміт безплатного плану — 20 на день, завтра знову доступно.',
    practiceHeading: 'Практика',
    startPractice: 'Почати практику',
    topicPrefix: (title) => `Тема: ${title}`,
    changeTopic: 'Змінити',
    wordsHeading: 'Слова',
    wordsToday: (count) => `Слова на сьогодні: ${count}`,
    wordsKnown: (count) => `Знаю: ${count}`,
    repeatWords: 'Повторити',
    myPathPrefix: (transition) => `Мій шлях: ${transition}`,
    progressLabel: 'Прогрес рівня',
    daysUntilExam: (days) => `До іспиту ${ruPlural(days, 'день', 'дні', 'днів')}`,
    editDate: 'Змінити дату',
    setDate: 'Задати дату іспиту',
    dateSheetTitle: 'Дата іспиту',
    dateSheetField: (placeholder) => `Дата іспиту (${placeholder})`,
    transition: (level) => {
      if (level === 'A2') return 'Початковий → A2';
      if (level === 'B2') return 'B1 → B2';
      return 'A2 → B1';
    }
  },
  firstRun: {
    progressStep: (step, total) => `${step} із ${total}`,
    greeting: 'Привіт, я Нора. Три коротких запитання, і почнемо.',
    step1Title: 'Якою мовою пояснювати?',
    step1GroupLabel: 'Мова пояснень',
    step2Title: 'Ціль та дата іспиту',
    step2LevelLabel: 'Який рівень потрібен?',
    step2LevelGroupLabel: 'Цільовий рівень',
    step2DateLabel: (placeholder) => `Дата іспиту (${placeholder})`,
    step2Unknown: 'Поки не знаю',
    step3Title: 'Знайомство',
    questionCounter: (index, total) => `Питання ${index} із ${total}`,
    speak: 'Говорити',
    done: 'Готово',
    answerLabel: 'Ваша відповідь',
    evaluating: 'Перевіряємо...',
    submit: 'Відповісти',
    writeAnswer: 'Написати відповідь',
    feedbackRegionLabel: 'Розбір відповіді',
    coachDownTitle: 'Відповідь прийнято',
    coachDownBody:
      'Відповідь прийнято. Розбір покажемо, коли сервіс перевірки буде доступний.',
    step4Title: 'Чудовий початок!',
    step4Subtitle: 'Ви сказали три фрази',
    allOk: 'Усі 3 відповіді прийнято без зауважень',
    someOk: (count, total) => `${count} із ${total} відповідей прийнято без зауважень`,
    errorsReviewed: 'Помилки розібрано, ви готові до практики',
    savedForReview: 'Відповіді збережено для перевірки',
    goHome: 'Перейти на головну'
  },
  practice: {
    pageTitle: 'Практика',
    coachUnavailable: 'Не вдалося отримати відповідь. Вашу відповідь збережено.',
    noSpeechSupport:
      'Розпізнавання мовлення не підтримується в цьому браузері. Ви можете відповідати текстом.',
    noMicPermission:
      'Доступ до мікрофона заблоковано. Дозвольте його в налаштуваннях браузера.',
    emptyHistory: 'Історія діалогу порожня.',
    selectTopicLabel: 'Вибір теми',
    modeStudy: 'Навчання',
    modeExam: 'Іспит',
    examPart1: 'Частина 1. Розкажіть про себе',
    examPart2: 'Частина 2. Опишіть картинку',
    examPart3: 'Частина 3. Розмова',
    examPartOther: (part) => `Частина ${part}`,
    examPartTransition: (partName) => `Перехід: ${partName}`,
    timerLabel: 'Таймер',
    noraThinking: 'Нора: думає…',
    noraListening: 'Нора: слухає',
    noraSpeaking: 'Нора: говорить',
    noraIdle: 'Нора',
    micThinking: 'Думаю…',
    micDone: 'Готово',
    micSpeak: 'Говорити',
    retry: 'Повторити',
    limitTitle: 'На сьогодні безплатні відповіді закінчилися',
    limitBody: (limit) =>
      `Ліміт безплатних відповідей — ${limit} на день. Завтра ліміт оновиться.`,
    limitDismiss: 'Зрозуміло',
    examinerRegion: 'Репліка екзаменатора',
    examinerBadge: 'Екзаменатор',
    exampleAnswer: 'Приклад відповіді',
    translationUnavailable: 'Переклад недоступний',
    translation: 'Переклад',
    history: 'Історія',
    learnerRegion: 'Ваша відповідь',
    answerLabel: 'Ваша відповідь',
    answerPlaceholder: 'Напишіть відповідь норвезькою...',
    send: 'Надіслати',
    writeAnswer: 'Написати відповідь',
    newMessages: 'Нові повідомлення',
    historyTitle: 'Історія діалогу',
    closeHistory: 'Закрити історію',
    senderYou: 'Ви'
  },
  feedback: {
    regionLabel: 'Розбір відповіді',
    okTitle: 'Добре!',
    errorsTitle: 'Розбір відповіді',
    listenFix: 'Слухати виправлення',
    listenBetter: 'Слухати кращий варіант',
    why: 'Чому?',
    moreErrors: (count) => `Ще ${ruPlural(count, 'зауваження', 'зауваження', 'зауважень')}`,
    betterVersion: 'Як сказати краще',
    repeatPhrase: 'Повторити фразу'
  },
  result: {
    partLabel: (part) => `Частина ${part}`,
    headerTitle: (topicName) => `Підсумок · ${topicName}`,
    headingPart: (part) => `Підсумок частини ${part}`,
    headingDefault: 'Підсумок практики',
    criteriaHeading: 'Оцінка за критеріями HK-dir',
    scoreUttale: 'Вимова',
    scoreOrdforrad: 'Словник',
    scoreGrammatikk: 'Граматика',
    scoreSamhandling: 'Взаємодія',
    tooFewAnswers: 'Замало відповідей для оцінки',
    estimateNote: 'Оцінка орієнтовна, це тренажер, а не іспит.',
    improvementsHeading: 'Що покращити',
    wordsHeading: 'Слова для повторення',
    wordAddedAria: (word) => `Слово «${word}» додано до словника`,
    wordAddAria: (word) => `Додати слово «${word}» до словника`,
    added: 'Додано',
    add: 'Додати',
    actionsLabel: 'Дії',
    goHome: 'На головну',
    tryAgain: 'Пройти ще раз',
    downloadReport: 'Завантажити звіт'
  },
  topicSheet: {
    title: 'Вибір теми',
    topicsListLabel: 'Теми іспиту',
    scenarioCount: (count) => ruPlural(count, 'сценарій', 'сценарії', 'сценаріїв'),
    customTopic: 'Своя тема',
    customLabel: 'Введіть власний текст або опис вакансії',
    customPlaceholder: 'Вставте текст норвезькою (до 4 000 символів)...',
    customPrivacyNote: 'Текст залишиться у браузері й піде лише для відповіді',
    customApply: 'Застосувати тему',
    practiceMode: 'Режим практики',
    finishPart: 'Завершити частину',
    finishPractice: 'Завершити практику'
  },
  words: {
    wordsTitle: 'Слова',
    cardCounter: (current, total) => `Картка ${current} із ${total}`,
    sessionComplete: 'Сесію завершено',
    emptyBody: 'Слова зараз перевіряє викладач. Скоро вони з’являться тут',
    summaryTitle: 'Підсумок на сьогодні',
    summaryLine: (n, r, c, k, t) =>
      `Нових: ${n} · Повторено: ${r} · Дійшли до контексту: ${c}. Ви знаєте: ${k} із ${t}`,
    backHome: 'Повернутися на головну',
    myPath: 'Мій шлях',
    stageBadge: (stage, level) => `Ступінь ${stage} із 4 · ${level}`,
    listen: 'Прослухати',
    meaning: 'Значення',
    example: 'Приклад',
    recallMeaning: 'Пригадайте значення',
    showAnswer: 'Показати відповідь',
    answer: 'Відповідь',
    rateAnswerLabel: 'Оцініть відповідь',
    gradeAgain: 'Не пригадав',
    gradeHard: 'Важко',
    gradeGood: 'Нормально',
    gradeEasy: 'Легко',
    writeNorwegianPrompt: 'Напишіть норвезькою (іменники — з артиклем)',
    hintPrefix: (hint) => `Підказка: ${hint}`,
    inputWordAria: 'Введіть слово норвезькою',
    inputWordPlaceholder: 'Напишіть відповідь...',
    check: 'Перевірити',
    correctAnswer: (expected) => `Вірно: ${expected}`,
    rightAnswerWas: (expected) => `Правильна відповідь: ${expected}`,
    clozePrompt: (translation) => `Вставте слово в точній граматичній формі (${translation})`,
    inputFormAria: 'Введіть точну форму слова',
    inputFormPlaceholder: 'Точна форма...',
    requiredForm: (expected) => `Потрібна форма: ${expected}`,
    listenSentence: 'Прослухати речення',
    savedHeading: 'Мої збережені слова',
    savedEmpty: 'Збережених слів поки немає. У практиці можна зберігати нові слова.'
  },
  profile: {
    title: 'Профіль та налаштування',
    langLevelGroup: 'Мова та рівень',
    explanationLang: 'Мова пояснень',
    targetLevel: 'Цільовий рівень',
    examDateLabel: (placeholder) => `Дата іспиту (${placeholder})`,
    practiceGroup: 'Практика',
    autoSendLabel: 'Відправляти одразу після «Готово»',
    voiceGroup: 'Голос',
    examinerVoice: 'Голос екзаменатора',
    noVoiceFound: 'Норвезький голос не знайдено на цьому пристрої.',
    searchingVoices: 'Шукаємо голоси…',
    testVoice: 'Перевірити голос',
    speechTempo: 'Темп мови екзаменатора',
    subtitlesLabel: 'Субтитри екзаменатора',
    appearanceGroup: 'Вигляд',
    textSize: 'Розмір тексту',
    sizeSm: 'Стандартний',
    sizeMd: 'Великий',
    sizeLg: 'Дуже великий',
    contrastLabel: 'Підвищений контраст',
    themeLabel: 'Тема оформлення',
    themeLight: 'Світла',
    themeDark: 'Темна',
    themeSystem: 'Системна',
    accountGroup: 'Акаунт',
    emailLabel: 'Електронна пошта',
    notSignedIn: 'Не ввійшли',
    guestMode: 'Гостьовий режим',
    deleteSoon: 'Видалити акаунт (Скоро)'
  }
};

const MESSAGES_EN: AppMessages = {
  common: {
    back: 'Back',
    close: 'Close',
    clear: 'Clear',
    save: 'Save',
    next: 'Next',
    listen: 'Listen',
    skip: 'Skip',
    profile: 'Profile',
    signOut: 'Sign out',
    signIn: 'Sign in',
    on: 'On',
    off: 'Off'
  },
  topics: {
    arbeid: 'Work',
    bolig: 'Housing',
    helse: 'Doctor',
    familie: 'Family',
    handel: 'Shop',
    transport: 'Transport',
    fritid: 'Free time'
  },
  modules: {
    jobbintervju: 'Job interview',
    pensum: 'Coursework',
    custom: 'Custom topic'
  },
  pathHome: {
    greeting: 'Hello',
    greetingNamed: (name) => `Hello, ${name}`,
    title: 'Today: 10 minutes of practice',
    resumeTitle: 'Complete intro',
    resumeBody: 'A short 3-minute practice to gauge your current level.',
    resumeStart: 'Complete intro',
    resumeDismiss: 'Dismiss',
    limitTitle: 'Free replies used up for today',
    limitBody: 'The free plan limit is 20 per day. It resets tomorrow.',
    practiceHeading: 'Practice',
    startPractice: 'Start practice',
    topicPrefix: (title) => `Topic: ${title}`,
    changeTopic: 'Change',
    wordsHeading: 'Words',
    wordsToday: (count) => `Words today: ${count}`,
    wordsKnown: (count) => `Known: ${count}`,
    repeatWords: 'Review',
    myPathPrefix: (transition) => `My path: ${transition}`,
    progressLabel: 'Level progress',
    daysUntilExam: (days) => `${days} ${days === 1 ? 'day' : 'days'} until exam`,
    editDate: 'Change date',
    setDate: 'Set exam date',
    dateSheetTitle: 'Exam date',
    dateSheetField: (placeholder) => `Exam date (${placeholder})`,
    transition: (level) => {
      if (level === 'A2') return 'Beginner → A2';
      if (level === 'B2') return 'B1 → B2';
      return 'A2 → B1';
    }
  },
  firstRun: {
    progressStep: (step, total) => `${step} of ${total}`,
    greeting: "Hi, I'm Nora. Three quick questions, and we'll begin.",
    step1Title: 'Which language for explanations?',
    step1GroupLabel: 'Explanation language',
    step2Title: 'Target level and exam date',
    step2LevelLabel: 'What level do you need?',
    step2LevelGroupLabel: 'Target level',
    step2DateLabel: (placeholder) => `Exam date (${placeholder})`,
    step2Unknown: 'Not sure yet',
    step3Title: 'Welcome',
    questionCounter: (index, total) => `Question ${index} of ${total}`,
    speak: 'Speak',
    done: 'Done',
    answerLabel: 'Your answer',
    evaluating: 'Checking...',
    submit: 'Submit',
    writeAnswer: 'Type answer',
    feedbackRegionLabel: 'Answer feedback',
    coachDownTitle: 'Answer accepted',
    coachDownBody:
      'Answer accepted. Feedback will be shown when the checking service is available.',
    step4Title: 'Great start!',
    step4Subtitle: 'You spoke three phrases',
    allOk: 'All 3 answers accepted without errors',
    someOk: (count, total) => `${count} of ${total} answers accepted without remarks`,
    errorsReviewed: 'Errors reviewed, ready for practice',
    savedForReview: 'Answers saved for review',
    goHome: 'Go to home'
  },
  practice: {
    pageTitle: 'Practice',
    coachUnavailable: 'Could not get a reply. Your answer is saved.',
    noSpeechSupport:
      'Speech recognition is not supported in this browser. You can answer by typing.',
    noMicPermission:
      'Microphone access is blocked. Allow it in your browser settings.',
    emptyHistory: 'Conversation history is empty.',
    selectTopicLabel: 'Select topic',
    modeStudy: 'Study',
    modeExam: 'Exam',
    examPart1: 'Part 1. Tell about yourself',
    examPart2: 'Part 2. Describe the picture',
    examPart3: 'Part 3. Conversation',
    examPartOther: (part) => `Part ${part}`,
    examPartTransition: (partName) => `Moving to: ${partName}`,
    timerLabel: 'Timer',
    noraThinking: 'Nora: thinking…',
    noraListening: 'Nora: listening',
    noraSpeaking: 'Nora: speaking',
    noraIdle: 'Nora',
    micThinking: 'Thinking…',
    micDone: 'Done',
    micSpeak: 'Speak',
    retry: 'Retry',
    limitTitle: 'Free replies used up for today',
    limitBody: (limit) =>
      `The free reply limit is ${limit} per day. It resets tomorrow.`,
    limitDismiss: 'Got it',
    examinerRegion: 'Examiner prompt',
    examinerBadge: 'Examiner',
    exampleAnswer: 'Example answer',
    translationUnavailable: 'Translation unavailable',
    translation: 'Translation',
    history: 'History',
    learnerRegion: 'Your answer',
    answerLabel: 'Your answer',
    answerPlaceholder: 'Write your answer in Norwegian...',
    send: 'Send',
    writeAnswer: 'Type answer',
    newMessages: 'New messages',
    historyTitle: 'Conversation history',
    closeHistory: 'Close history',
    senderYou: 'You'
  },
  feedback: {
    regionLabel: 'Answer feedback',
    okTitle: 'Good!',
    errorsTitle: 'Answer feedback',
    listenFix: 'Listen to correction',
    listenBetter: 'Listen to better version',
    why: 'Why?',
    moreErrors: (count) => `${count} more ${count === 1 ? 'note' : 'notes'}`,
    betterVersion: 'How to say it better',
    repeatPhrase: 'Repeat phrase'
  },
  result: {
    partLabel: (part) => `Part ${part}`,
    headerTitle: (topicName) => `Result · ${topicName}`,
    headingPart: (part) => `Part ${part} result`,
    headingDefault: 'Practice result',
    criteriaHeading: 'HK-dir criteria estimate',
    scoreUttale: 'Pronunciation',
    scoreOrdforrad: 'Vocabulary',
    scoreGrammatikk: 'Grammar',
    scoreSamhandling: 'Interaction',
    tooFewAnswers: 'Too few answers to estimate',
    estimateNote: 'Estimate is approximate; this is a trainer, not an exam.',
    improvementsHeading: 'What to improve',
    wordsHeading: 'Words to review',
    wordAddedAria: (word) => `Word "${word}" added to vocabulary`,
    wordAddAria: (word) => `Add word "${word}" to vocabulary`,
    added: 'Added',
    add: 'Add',
    actionsLabel: 'Actions',
    goHome: 'Go home',
    tryAgain: 'Practice again',
    downloadReport: 'Download report'
  },
  topicSheet: {
    title: 'Select Topic',
    topicsListLabel: 'Exam topics',
    scenarioCount: (count) => `${count} ${count === 1 ? 'scenario' : 'scenarios'}`,
    customTopic: 'Custom Topic',
    customLabel: 'Enter custom text or job vacancy description',
    customPlaceholder: 'Paste Norwegian text (up to 4,000 characters)...',
    customPrivacyNote: 'Text stays in the browser and is sent only to generate a reply',
    customApply: 'Apply topic',
    practiceMode: 'Practice mode',
    finishPart: 'Finish part',
    finishPractice: 'Finish practice'
  },
  words: {
    wordsTitle: 'Words',
    cardCounter: (current, total) => `Card ${current} of ${total}`,
    sessionComplete: 'Session complete',
    emptyBody: 'Words are being reviewed by a teacher. They will appear here soon',
    summaryTitle: 'Summary for today',
    summaryLine: (n, r, c, k, t) =>
      `New: ${n} · Reviewed: ${r} · Reached context: ${c}. Known: ${k} of ${t}`,
    backHome: 'Back to home',
    myPath: 'My path',
    stageBadge: (stage, level) => `Stage ${stage} of 4 · ${level}`,
    listen: 'Listen',
    meaning: 'Meaning',
    example: 'Example',
    recallMeaning: 'Recall the meaning',
    showAnswer: 'Show answer',
    answer: 'Answer',
    rateAnswerLabel: 'Rate your answer',
    gradeAgain: 'Again',
    gradeHard: 'Hard',
    gradeGood: 'Good',
    gradeEasy: 'Easy',
    writeNorwegianPrompt: 'Type in Norwegian (include article for nouns)',
    hintPrefix: (hint) => `Hint: ${hint}`,
    inputWordAria: 'Type the word in Norwegian',
    inputWordPlaceholder: 'Type your answer...',
    check: 'Check',
    correctAnswer: (expected) => `Correct: ${expected}`,
    rightAnswerWas: (expected) => `Correct answer: ${expected}`,
    clozePrompt: (translation) => `Insert the exact grammatical form (${translation})`,
    inputFormAria: 'Type the exact word form',
    inputFormPlaceholder: 'Exact form...',
    requiredForm: (expected) => `Required form: ${expected}`,
    listenSentence: 'Listen to sentence',
    savedHeading: 'My Saved Words',
    savedEmpty: 'No saved words yet. Save new words during practice.'
  },
  profile: {
    title: 'Profile & Settings',
    langLevelGroup: 'Language & Level',
    explanationLang: 'Explanation language',
    targetLevel: 'Target level',
    examDateLabel: (placeholder) => `Exam date (${placeholder})`,
    practiceGroup: 'Practice',
    autoSendLabel: 'Send right after "Done"',
    voiceGroup: 'Voice',
    examinerVoice: 'Examiner voice',
    noVoiceFound: 'No Norwegian voice found on this device.',
    searchingVoices: 'Searching voices…',
    testVoice: 'Test voice',
    speechTempo: 'Examiner speech tempo',
    subtitlesLabel: 'Examiner subtitles',
    appearanceGroup: 'Appearance',
    textSize: 'Text size',
    sizeSm: 'Standard',
    sizeMd: 'Large',
    sizeLg: 'Extra large',
    contrastLabel: 'High contrast',
    themeLabel: 'Theme',
    themeLight: 'Light',
    themeDark: 'Dark',
    themeSystem: 'System',
    accountGroup: 'Account',
    emailLabel: 'Email',
    notSignedIn: 'Not signed in',
    guestMode: 'Guest mode',
    deleteSoon: 'Delete account (Soon)'
  }
};

export function getMessages(l1: PathL1 | 'ua' = 'ru'): AppMessages {
  if (l1 === 'uk' || l1 === 'ua') return MESSAGES_UK;
  if (l1 === 'en') return MESSAGES_EN;
  return MESSAGES_RU;
}
