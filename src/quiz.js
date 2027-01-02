import { sound } from './audio.js?v=2.13.0';

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class QuizController {
  constructor(quizData, balance, state, callbacks) {
    this.quizData = quizData;
    this.balance = balance;
    this.state = state;
    this.callbacks = callbacks;

    this.questions = [];
    this.currentIndex = 0;
    this.score = 0;
    this.wrongAnswers = [];
    this.locked = false;

    this.els = {
      progressText: document.getElementById('quiz-progress-text'),
      progressBar: document.getElementById('quiz-progress-bar'),
      scoreLive: document.getElementById('quiz-score-live'),
      questionCard: document.getElementById('quiz-question-card'),
      source: document.getElementById('quiz-source'),
      questionText: document.getElementById('quiz-question-text'),
      options: document.getElementById('quiz-options'),
      resultCard: document.getElementById('quiz-result-card'),
      resultIcon: document.getElementById('quiz-result-icon'),
      resultTitle: document.getElementById('quiz-result-title'),
      resultDesc: document.getElementById('quiz-result-desc'),
      finalScore: document.getElementById('quiz-final-score'),
      wrongWrap: document.getElementById('quiz-wrong-list-wrap'),
      wrongList: document.getElementById('quiz-wrong-list'),
      // Modal
      explainModal: document.getElementById('modal-quiz-explain'),
      explainSource: document.getElementById('explain-source'),
      explainQuestion: document.getElementById('explain-question'),
      explainUserAns: document.getElementById('explain-user-ans'),
      explainCorrectAns: document.getElementById('explain-correct-ans'),
      explainText: document.getElementById('explain-text'),
      btnExplainClose: document.getElementById('btn-explain-close')
    };

    this._pendingAfterModal = null;
    this.els.btnExplainClose.addEventListener('click', () => {
      sound.playClick();
      this.els.explainModal.classList.add('hidden');
      if (this._pendingAfterModal) {
        const fn = this._pendingAfterModal;
        this._pendingAfterModal = null;
        fn();
      }
    });

    document.getElementById('btn-quiz-exit').addEventListener('click', () => {
      sound.playClick();
      this.callbacks.onExit();
    });

    document.getElementById('btn-quiz-retry').addEventListener('click', () => {
      sound.playClick();
      this.start();
    });

    document.getElementById('btn-quiz-done').addEventListener('click', () => {
      sound.playClick();
      this.callbacks.onComplete();
    });
  }

  start() {
    const cfg = this.balance.quiz;
    const pool = cfg.shuffleQuestions ? shuffleArray(this.quizData) : [...this.quizData];
    this.questions = pool.slice(0, cfg.questionCount).map((orig) => {
      if (!cfg.shuffleOptions) return { ...orig };
      const indexed = orig.options.map((text, idx) => ({ text, isAnswer: idx === orig.answerIndex }));
      const shuffled = shuffleArray(indexed);
      return {
        ...orig,
        options: shuffled.map((item) => item.text),
        answerIndex: shuffled.findIndex((item) => item.isAnswer)
      };
    });
    this.currentIndex = 0;
    this.score = 0;
    this.wrongAnswers = [];
    this.locked = false;

    this.els.questionCard.classList.remove('hidden');
    this.els.resultCard.classList.add('hidden');
    this._renderQuestion();
  }

  _renderQuestion() {
    const q = this.questions[this.currentIndex];
    const total = this.questions.length;
    this.locked = false;

    this.els.progressText.textContent = `${this.currentIndex + 1} / ${total}`;
    this.els.progressBar.style.width = `${((this.currentIndex + 1) / total) * 100}%`;
    this.els.scoreLive.textContent = `${this.score}점`;
    this.els.source.textContent = `${q.id} · ${q.category || q.source || '수렵 안전'}`;
    this.els.questionText.textContent = q.question;

    this.els.options.innerHTML = '';
    q.options.forEach((optText, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-option-btn';
      btn.innerHTML = `<span class="opt-num">${idx + 1}</span><span>${optText}</span>`;
      btn.addEventListener('click', () => this._handleAnswer(idx, btn));
      this.els.options.appendChild(btn);
    });
  }

  _handleAnswer(selectedIdx, clickedBtn) {
    if (this.locked) return;
    this.locked = true;

    const q = this.questions[this.currentIndex];
    const allBtns = Array.from(this.els.options.querySelectorAll('.quiz-option-btn'));
    const isCorrect = selectedIdx === q.answerIndex;

    allBtns[q.answerIndex]?.classList.add('correct');

    if (isCorrect) {
      sound.playHit(true);
      this.score += this.balance.quiz.pointsPerQuestion;
      this.els.scoreLive.textContent = `${this.score}점`;
      setTimeout(() => this._advance(), 520);
    } else {
      sound.playDryFire();
      clickedBtn.classList.add('wrong');
      const record = {
        question: q,
        userIndex: selectedIdx
      };
      this.wrongAnswers.push(record);
      this._openExplainModal(record, () => this._advance());
    }
  }

  _openExplainModal(record, onClose) {
    const { question, userIndex } = record;
    this.els.explainSource.textContent = `${question.id} · ${question.category || question.source || ''}`;
    this.els.explainQuestion.textContent = question.question;
    this.els.explainUserAns.textContent = question.options[userIndex];
    this.els.explainCorrectAns.textContent = question.options[question.answerIndex];
    this.els.explainText.textContent = question.explanation;

    this._pendingAfterModal = onClose || null;
    this.els.explainModal.classList.remove('hidden');
  }

  _advance() {
    this.currentIndex += 1;
    if (this.currentIndex < this.questions.length) {
      this._renderQuestion();
    } else {
      this._showResult();
    }
  }

  _showResult() {
    const passScore = this.balance.quiz.passScore;
    const passed = this.score >= passScore;
    this.state.recordQuizResult(this.score);
    this.callbacks.onStateChange();

    this.els.questionCard.classList.add('hidden');
    this.els.resultCard.classList.remove('hidden');

    this.els.resultIcon.textContent = passed ? '🏅' : '📋';
    this.els.resultTitle.textContent = passed ? '수렵면허 필기 합격!' : '아쉽지만 불합격입니다';
    this.els.resultDesc.textContent = passed
      ? '축하합니다! 이제 야간 본게임(5개 산악 구역) 출동이 해금되었습니다.'
      : `합격 기준은 ${passScore}점 이상입니다. 오답 해설을 확인하고 재도전하세요.`;
    this.els.finalScore.textContent = `${this.score}점`;
    this.els.finalScore.style.color = passed ? 'var(--accent)' : 'var(--danger)';

    if (this.wrongAnswers.length > 0) {
      this.els.wrongWrap.classList.remove('hidden');
      this.els.wrongList.innerHTML = '';
      this.wrongAnswers.forEach((rec, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'wrong-item-btn';
        btn.textContent = `오답 ${i + 1}. ${rec.question.question}`;
        btn.addEventListener('click', () => {
          sound.playClick();
          this._openExplainModal(rec, null);
        });
        this.els.wrongList.appendChild(btn);
      });
    } else {
      this.els.wrongWrap.classList.add('hidden');
    }
  }
}
