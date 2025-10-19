/**
 * Enhanced Pro-Growth Flashcards PWA
 * Complete working version with progress stats
 */

// Check if FlashcardApp is already defined to prevent redeclaration
if (typeof FlashcardApp === 'undefined') {
  class FlashcardApp {
    constructor() {
      this.db = null;
      this.currentCards = [];
      this.currentCardIndex = 0;
      this.isAnswerVisible = false;
      this.categories = new Set();
      this.categoryProgress = new Map();
      this.timer = {
        startTime: null,
        elapsed: 0,
        interval: null,
        isRunning: false
      };
      this.currentCategory = '';
      this.init();
    }

    /**
     * Initialize the application
     */
    async init() {
      try {
        await this.initIndexedDB();
        this.bindEvents();
        await this.loadExistingCards();
        this.registerServiceWorker();
        this.initTimer();
      } catch (error) {
        console.error('Failed to initialize app:', error);
        this.showError('Failed to initialize app. Please refresh the page.');
      }
    }

    /**
     * Initialize IndexedDB for local storage
     */
    async initIndexedDB() {
      return new Promise((resolve, reject) => {
        const request = indexedDB.open('ProGrowthFlashcardsDB_v1', 2);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          this.db = request.result;
          resolve();
        };
        request.onupgradeneeded = (event) => {
          const db = event.target.result;
          // Create flashcards store
          if (!db.objectStoreNames.contains('flashcards')) {
            const store = db.createObjectStore('flashcards', { keyPath: 'id', autoIncrement: true });
            store.createIndex('category', 'category', { unique: false });
            store.createIndex('nextReview', 'nextReview', { unique: false });
          }
          // Create category progress store
          if (!db.objectStoreNames.contains('categoryProgress')) {
            db.createObjectStore('categoryProgress', { keyPath: 'category' });
          }
          // Create study sessions store
          if (!db.objectStoreNames.contains('studySessions')) {
            const sessionStore = db.createObjectStore('studySessions', { keyPath: 'id', autoIncrement: true });
            sessionStore.createIndex('date', 'date', { unique: false });
          }
        };
      });
    }

    /**
     * Bind event listeners
     */
    bindEvents() {
      // File input change
      const fileInput = document.getElementById('file-input');
      if (fileInput) {
        fileInput.addEventListener('change', (e) => {
          const file = e.target.files[0];
          if (file) {
            document.getElementById('import-btn').disabled = false;
            document.querySelector('.import__label').textContent = file.name;
          }
        });
      }

      // Import button
      const importBtn = document.getElementById('import-btn');
      if (importBtn) {
        importBtn.addEventListener('click', () => {
          this.handleFileImport();
        });
      }

      // Category filter
      const categoryFilter = document.getElementById('category-filter');
      if (categoryFilter) {
        categoryFilter.addEventListener('change', (e) => {
          this.filterByCategory(e.target.value);
        });
      }

      // Flashcard interactions
      const flashcard = document.getElementById('flashcard');
      if (flashcard) {
        flashcard.addEventListener('click', () => {
          this.toggleAnswer();
        });
        flashcard.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            this.toggleAnswer();
          }
        });
      }

      // Difficulty buttons
      const easyBtn = document.getElementById('easy-btn');
      const difficultBtn = document.getElementById('difficult-btn');
      if (easyBtn) easyBtn.addEventListener('click', () => this.markCard('easy'));
      if (difficultBtn) difficultBtn.addEventListener('click', () => this.markCard('difficult'));

      // Control buttons
      const exportBtn = document.getElementById('export-progress');
      if (exportBtn) exportBtn.addEventListener('click', () => this.exportProgress());
      
      const resetBtn = document.getElementById('reset-btn');
      if (resetBtn) resetBtn.addEventListener('click', () => this.showResetConfirmation());
      
      const helpBtn = document.getElementById('help-btn');
      if (helpBtn) helpBtn.addEventListener('click', () => this.showSampleModal());
      
      const showSampleBtn = document.getElementById('show-sample-btn');
      if (showSampleBtn) showSampleBtn.addEventListener('click', () => this.showSampleModal());
      
      const closeModalBtn = document.getElementById('close-modal');
      if (closeModalBtn) closeModalBtn.addEventListener('click', () => this.hideSampleModal());

      // Format tabs
      document.querySelectorAll('.format-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
          this.switchFormatTab(e.target.dataset.format);
        });
      });

      // Timer controls
      const timerStart = document.getElementById('timer-start');
      const timerPause = document.getElementById('timer-pause');
      const timerReset = document.getElementById('timer-reset');
      
      if (timerStart) timerStart.addEventListener('click', () => this.startTimer());
      if (timerPause) timerPause.addEventListener('click', () => this.pauseTimer());
      if (timerReset) timerReset.addEventListener('click', () => this.resetTimer());

      // Modal backdrop click
      const modal = document.getElementById('sample-modal');
      if (modal) {
        modal.addEventListener('click', (e) => {
          if (e.target.id === 'sample-modal') {
            this.hideSampleModal();
          }
        });
      }
    }

    /**
     * Handle file import with performance timing
     */
    async handleFileImport() {
      const startTime = performance.now();
      const fileInput = document.getElementById('file-input');
      const file = fileInput?.files[0];
      if (!file) {
        this.showError('Please select a file to import.');
        return;
      }

      try {
        this.showLoading(true);
        const text = await this.readFile(file);
        const cards = await this.parseFileContent(text, file.type);
        if (cards.length === 0) {
          throw new Error('No valid flashcards found in the file.');
        }

        await this.saveCardsToIndexedDB(cards);
        await this.loadExistingCards();
        
        // Update progress stats after import
        await this.updateProgressStats();
        
        const endTime = performance.now();
        const duration = endTime - startTime;
        this.showSuccess(`Successfully imported ${cards.length} flashcards`);
        
        // Show app sections
        document.getElementById('import-section').style.display = 'none';
        document.getElementById('controls-section').style.display = 'block';
        document.getElementById('flashcard-section').style.display = 'block';
        document.getElementById('progress-section').style.display = 'block';
        document.querySelector('.header__actions').style.display = 'flex';
        
      } catch (error) {
        console.error('Import failed:', error);
        this.showError(error.message || 'Failed to import flashcards. Please check your file format.');
      } finally {
        this.showLoading(false);
      }
    }

    /**
     * Read file content
     */
    readFile(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => resolve(e.target.result);
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsText(file);
      });
    }

    /**
     * Parse file content (CSV or JSON)
     */
    async parseFileContent(text, fileType) {
      const cards = [];
      try {
        if (fileType.includes('json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
          const data = JSON.parse(text);
          const cardArray = Array.isArray(data) ? data : [data];
          cardArray.forEach((item) => {
            if (item.question && item.answer) {
              cards.push({
                question: String(item.question).trim(),
                answer: String(item.answer).trim(),
                category: String(item.category || 'General').trim(),
                easeFactor: 2.5,
                interval: 1,
                nextReview: new Date().toISOString().split('T')[0],
                lastReviewed: null,
                reviewCount: 0
              });
            }
          });
        } else {
          // Parse CSV
          const lines = text.split('\n').filter(line => line.trim());
          if (lines.length === 0) throw new Error('Empty file');
          
          const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
          const questionIndex = headers.findIndex(h => h.includes('question'));
          const answerIndex = headers.findIndex(h => h.includes('answer'));
          const categoryIndex = headers.findIndex(h => h.includes('category'));
          
          if (questionIndex === -1 || answerIndex === -1) {
            throw new Error('CSV must contain "question" and "answer" columns');
          }

          for (let i = 1; i < lines.length; i++) {
            const values = this.parseCSVLine(lines[i]);
            if (values.length > Math.max(questionIndex, answerIndex) && values[questionIndex] && values[answerIndex]) {
              cards.push({
                question: String(values[questionIndex]).trim(),
                answer: String(values[answerIndex]).trim(),
                category: String(values[categoryIndex] || 'General').trim(),
                easeFactor: 2.5,
                interval: 1,
                nextReview: new Date().toISOString().split('T')[0],
                lastReviewed: null,
                reviewCount: 0
              });
            }
          }
        }
      } catch (error) {
        throw new Error(`Failed to parse file: ${error.message}`);
      }

      return cards.filter(card => card.question && card.answer);
    }

    /**
     * Parse CSV line handling quoted values
     */
    parseCSVLine(line) {
      const values = [];
      let current = '';
      let inQuotes = false;
      
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          values.push(current.trim().replace(/^"|"$/g, ''));
          current = '';
        } else {
          current += char;
        }
      }
      values.push(current.trim().replace(/^"|"$/g, ''));
      return values;
    }

    /**
     * Save cards to IndexedDB
     */
    async saveCardsToIndexedDB(cards) {
      return new Promise((resolve, reject) => {
        const transaction = this.db.transaction(['flashcards'], 'readwrite');
        const store = transaction.objectStore('flashcards');
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        
        cards.forEach(card => {
          store.add(card);
          this.categories.add(card.category);
        });
      });
    }

    /**
     * Get all cards from IndexedDB
     */
    async getAllCards() {
      return new Promise((resolve, reject) => {
        const transaction = this.db.transaction(['flashcards'], 'readonly');
        const store = transaction.objectStore('flashcards');
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }

    /**
     * Load existing cards on app startup
     */
    async loadExistingCards() {
      try {
        const allCards = await this.getAllCards();
        if (allCards.length > 0) {
          this.categories.clear();
          allCards.forEach(card => this.categories.add(card.category));
          this.updateCategoryFilter();
          await this.loadDueCards();
          
          // Update progress stats
          await this.updateProgressStats();
          
          document.getElementById('import-section').style.display = 'none';
          document.getElementById('controls-section').style.display = 'block';
          document.getElementById('flashcard-section').style.display = 'block';
          document.getElementById('progress-section').style.display = 'block';
          const headerActions = document.querySelector('.header__actions');
          if (headerActions) headerActions.style.display = 'flex';
        }
      } catch (error) {
        console.error('Failed to load existing cards:', error);
      }
    }

    /**
     * Load due cards for review
     */
    async loadDueCards(category = '') {
      try {
        const today = new Date().toISOString().split('T')[0];
        const allCards = await this.getAllCards();
        let dueCards = allCards.filter(card => {
          const cardDate = card.nextReview || today;
          return cardDate <= today;
        });

        if (category) {
          dueCards = dueCards.filter(card => card.category === category);
        }

        this.currentCards = this.shuffleArray(dueCards);
        this.currentCardIndex = 0;
        this.isAnswerVisible = false;
        this.displayCurrentCard();
        this.updateProgress();
      } catch (error) {
        console.error('Failed to load due cards:', error);
        this.showError('Failed to load flashcards.');
      }
    }

    /**
     * Shuffle array using Fisher-Yates algorithm
     */
    shuffleArray(array) {
      const shuffled = [...array];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      return shuffled;
    }

    /**
     * Display current flashcard
     */
    displayCurrentCard() {
      const questionEl = document.getElementById('flashcard-question');
      const answerEl = document.getElementById('flashcard-answer');
      const categoryEl = document.getElementById('flashcard-category-text');
      const actionsEl = document.getElementById('flashcard-actions');
      const noCardsEl = document.getElementById('no-cards');
      const flashcardEl = document.getElementById('flashcard');

      if (this.currentCards.length === 0 || this.currentCardIndex >= this.currentCards.length) {
        if (flashcardEl) flashcardEl.style.display = 'none';
        if (actionsEl) actionsEl.style.display = 'none';
        if (noCardsEl) noCardsEl.style.display = 'block';
        return;
      }

      const card = this.currentCards[this.currentCardIndex];
      if (flashcardEl) flashcardEl.style.display = 'block';
      if (noCardsEl) noCardsEl.style.display = 'none';
      if (questionEl) questionEl.textContent = card.question;
      if (answerEl) {
        answerEl.textContent = card.answer;
        answerEl.style.display = 'none';
      }
      if (categoryEl) categoryEl.textContent = card.category;
      if (actionsEl) actionsEl.style.display = 'none';
      this.isAnswerVisible = false;
      if (flashcardEl) flashcardEl.setAttribute('aria-label', 'Click to reveal answer');
    }

    /**
     * Toggle answer visibility
     */
    toggleAnswer() {
      const answerEl = document.getElementById('flashcard-answer');
      const actionsEl = document.getElementById('flashcard-actions');
      const flashcardEl = document.getElementById('flashcard');
      
      if (!this.isAnswerVisible && answerEl && actionsEl) {
        answerEl.style.display = 'block';
        actionsEl.style.display = 'flex';
        this.isAnswerVisible = true;
        if (flashcardEl) flashcardEl.setAttribute('aria-label', 'Answer revealed. Use difficulty buttons below.');
      }
    }

    /**
     * Update category filter dropdown
     */
    updateCategoryFilter() {
      const select = document.getElementById('category-filter');
      if (!select) return;
      
      while (select.children.length > 1) {
        select.removeChild(select.lastChild);
      }

      Array.from(this.categories).sort().forEach(category => {
        const option = document.createElement('option');
        option.value = category;
        option.textContent = category;
        select.appendChild(option);
      });
    }

    /**
     * Filter cards by category
     */
    filterByCategory(category) {
      this.loadDueCards(category);
    }

    /**
     * Update session progress bar
     */
    updateProgress() {
      const progressFill = document.getElementById('progress-fill');
      const progressText = document.getElementById('progress-text');
      const total = this.currentCards.length;
      const completed = this.currentCardIndex;
      const percentage = total > 0 ? (completed / total) * 100 : 0;
      
      if (progressFill) progressFill.style.width = `${percentage}%`;
      if (progressText) progressText.textContent = `${completed} / ${total}`;
    }

 /**
 * Update progress statistics display
 */
async updateProgressStats() {
  try {
    const allCards = await this.getAllCards();
    const today = new Date().toISOString().split('T')[0];
    
    const totalCards = allCards.length;
    const reviewedToday = allCards.filter(card => card.lastReviewed === today).length;
    
    // NEW LOGIC: Count cards marked as "easy" (easeFactor > 2.5, since they start at 2.5)
    const masteredCards = allCards.filter(card => card.easeFactor > 2.5).length;
    
    // Update the progress stats elements
    const totalEl = document.getElementById('total-cards');
    const reviewedEl = document.getElementById('reviewed-today');
    const masteredEl = document.getElementById('mastered-cards');
    
    if (totalEl) totalEl.textContent = totalCards;
    if (reviewedEl) reviewedEl.textContent = reviewedToday;
    if (masteredEl) masteredEl.textContent = masteredCards;
    
    console.log(`Progress updated: ${totalCards} total, ${reviewedToday} today, ${masteredCards} mastered`);
    
  } catch (error) {
    console.error('Failed to update progress stats:', error);
  }
}


    /**
     * Mark card as easy or difficult and update spaced repetition
     */
    async markCard(difficulty) {
      if (this.currentCards.length === 0) return;
      
      const card = this.currentCards[this.currentCardIndex];
      const now = new Date();
      card.lastReviewed = now.toISOString().split('T')[0];
      card.reviewCount++;
      
      if (difficulty === 'easy') {
        card.easeFactor = Math.min(card.easeFactor + 0.1, 3.0);
        card.interval = Math.round(card.interval * card.easeFactor);
      } else {
        card.easeFactor = Math.max(card.easeFactor - 0.2, 1.3);
        card.interval = Math.max(1, Math.round(card.interval * 0.5));
      }
      
      const nextReview = new Date(now);
      nextReview.setDate(nextReview.getDate() + card.interval);
      card.nextReview = nextReview.toISOString().split('T')[0];
      
      try {
        await this.updateCard(card);
        this.currentCardIndex++;
        this.displayCurrentCard();
        this.updateProgress();
        
        // Update progress stats after marking card
        await this.updateProgressStats();
        
      } catch (error) {
        console.error('Failed to update card:', error);
        this.showError('Failed to save progress.');
      }
    }

    /**
     * Update card in IndexedDB
     */
    async updateCard(card) {
      return new Promise((resolve, reject) => {
        const transaction = this.db.transaction(['flashcards'], 'readwrite');
        const store = transaction.objectStore('flashcards');
        const request = store.put(card);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
    }

    /**
     * Show reset confirmation dialog
     */
    showResetConfirmation() {
      if (confirm('Do you want to upload a new file? This will clear all current flashcards and progress.')) {
        this.clearAllData().then(() => {
          this.resetToInitialState();
          this.showSuccess('All data cleared. You can now upload a new file.');
        }).catch(error => {
          console.error('Failed to reset data:', error);
          this.showError('Failed to reset data. Please refresh the page.');
        });
      }
    }

    /**
     * Clear all data from IndexedDB
     */
    async clearAllData() {
      return new Promise((resolve, reject) => {
        const transaction = this.db.transaction(['flashcards', 'categoryProgress', 'studySessions'], 'readwrite');
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        
        transaction.objectStore('flashcards').clear();
        transaction.objectStore('categoryProgress').clear();
        transaction.objectStore('studySessions').clear();
      });
    }

    /**
     * Reset app to initial state
     */
    resetToInitialState() {
      document.getElementById('import-section').style.display = 'block';
      document.getElementById('controls-section').style.display = 'none';
      document.getElementById('flashcard-section').style.display = 'none';
      document.getElementById('progress-section').style.display = 'none';
      const headerActions = document.querySelector('.header__actions');
      if (headerActions) headerActions.style.display = 'none';
      
      const fileInput = document.getElementById('file-input');
      const importBtn = document.getElementById('import-btn');
      const importLabel = document.querySelector('.import__label');
      
      if (fileInput) fileInput.value = '';
      if (importBtn) importBtn.disabled = true;
      if (importLabel) importLabel.textContent = 'Choose File';
      
      this.currentCards = [];
      this.currentCardIndex = 0;
      this.categories.clear();
      this.categoryProgress.clear();
      this.currentCategory = '';
      this.resetTimer();
    }

    /**
     * Export progress data
     */
    async exportProgress() {
      try {
        const allCards = await this.getAllCards();
        const today = new Date().toISOString().split('T')[0];
        
        const progressData = {
          exportDate: today,
          totalCards: allCards.length,
          categories: Array.from(this.categories),
          reviewStats: {
            reviewedToday: allCards.filter(card => card.lastReviewed === today).length,
            masteredCards: allCards.filter(card => card.reviewCount >= 3 && card.easeFactor > 2.0).length
          }
        };
        
        const blob = new Blob([JSON.stringify(progressData, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `flashcard-progress-${today}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        this.showSuccess('Progress exported successfully!');
      } catch (error) {
        console.error('Failed to export progress:', error);
        this.showError('Failed to export progress.');
      }
    }

    /**
     * Show/hide modal methods
     */
    showSampleModal() {
      const modal = document.getElementById('sample-modal');
      if (modal) modal.style.display = 'flex';
    }

    hideSampleModal() {
      const modal = document.getElementById('sample-modal');
      if (modal) modal.style.display = 'none';
    }

    switchFormatTab(format) {
      document.querySelectorAll('.format-tab').forEach(tab => {
        tab.classList.toggle('format-tab--active', tab.dataset.format === format);
      });
      document.querySelectorAll('.format-content').forEach(content => {
        content.classList.toggle('format-content--active', content.id === `${format}-format`);
      });
    }

    /**
     * Timer methods
     */
    initTimer() {
      this.updateTimerDisplay();
    }

    startTimer() {
      if (!this.timer.isRunning) {
        this.timer.startTime = Date.now() - this.timer.elapsed;
        this.timer.interval = setInterval(() => {
          this.timer.elapsed = Date.now() - this.timer.startTime;
          this.updateTimerDisplay();
        }, 1000);
        this.timer.isRunning = true;
        
        const startBtn = document.getElementById('timer-start');
        const pauseBtn = document.getElementById('timer-pause');
        if (startBtn) startBtn.disabled = true;
        if (pauseBtn) pauseBtn.disabled = false;
      }
    }

    pauseTimer() {
      if (this.timer.isRunning) {
        clearInterval(this.timer.interval);
        this.timer.isRunning = false;
        
        const startBtn = document.getElementById('timer-start');
        const pauseBtn = document.getElementById('timer-pause');
        if (startBtn) startBtn.disabled = false;
        if (pauseBtn) pauseBtn.disabled = true;
      }
    }

    resetTimer() {
      clearInterval(this.timer.interval);
      this.timer.elapsed = 0;
      this.timer.startTime = null;
      this.timer.isRunning = false;
      this.updateTimerDisplay();
      
      const startBtn = document.getElementById('timer-start');
      const pauseBtn = document.getElementById('timer-pause');
      if (startBtn) startBtn.disabled = false;
      if (pauseBtn) pauseBtn.disabled = true;
    }

    updateTimerDisplay() {
      const minutes = Math.floor(this.timer.elapsed / 60000);
      const seconds = Math.floor((this.timer.elapsed % 60000) / 1000);
      const display = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
      const timerDisplay = document.getElementById('timer-display');
      if (timerDisplay) timerDisplay.textContent = display;
    }

    /**
     * Utility methods
     */
    showLoading(show) {
      const loadingEl = document.getElementById('loading');
      if (loadingEl) loadingEl.style.display = show ? 'flex' : 'none';
    }

    showSuccess(message) {
      this.showStatus(message, 'success');
    }

    showError(message) {
      this.showStatus(message, 'error');
    }

    showStatus(message, type) {
      const statusEl = document.getElementById('import-status');
      if (statusEl) {
        statusEl.textContent = message;
        statusEl.className = `status status--${type}`;
        setTimeout(() => {
          statusEl.textContent = '';
          statusEl.className = 'status';
        }, 5000);
      }
    }

    /**
     * Register service worker for PWA functionality
     */
    async registerServiceWorker() {
      if ('serviceWorker' in navigator) {
        try {
          const registration = await navigator.serviceWorker.register('./service-worker.js', {
            scope: './'
          });
          console.log('[ServiceWorker] Registration successful with scope:', registration.scope);
          
          // Listen for updates
          registration.addEventListener('updatefound', () => {
            console.log('[ServiceWorker] New service worker found, installing...');
          });
        } catch (error) {
          console.log('[ServiceWorker] Registration failed:', error);
          // Don't show error to user - app works without SW
        }
      } else {
        console.log('[ServiceWorker] Service workers are not supported');
      }
    }
  }

  // Global functions for sample downloads
  window.downloadSampleCSV = function() {
    const csvContent = `question,answer,category
"What is spaced repetition?","A learning technique that uses increasing intervals between reviews","Pedagogy"
"How do you motivate students?","Use positive reinforcement and clear goals","Classroom Management"
"What is active learning?","Learning that engages students in the process","Teaching Methods"
"Define scaffolding in education","Temporary support structures to help students achieve learning goals","Instructional Design"`;
    downloadFile(csvContent, 'sample-flashcards.csv', 'text/csv');
  };

  window.downloadSampleJSON = function() {
    const jsonContent = `[
  {
    "question": "What is spaced repetition?",
    "answer": "A learning technique that uses increasing intervals between reviews",
    "category": "Pedagogy"
  },
  {
    "question": "How do you motivate students?",
    "answer": "Use positive reinforcement and clear goals",
    "category": "Classroom Management"
  },
  {
    "question": "What is active learning?",
    "answer": "Learning that engages students in the process",
    "category": "Teaching Methods"
  }
]`;
    downloadFile(jsonContent, 'sample-flashcards.json', 'application/json');
  };

  function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Initialize app when DOM is loaded
  document.addEventListener('DOMContentLoaded', () => {
    if (typeof window.flashcardApp === 'undefined') {
      window.flashcardApp = new FlashcardApp();
    }
  });
} // End of FlashcardApp check
