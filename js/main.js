let centralViewHistoryStack = [];
let databaseSessionProfileRecord = null;
let currentLimitAllocationCode = null;
let realtimeTickerLoopEngine = null;
let isDataStreamEngineRunning = false;
let accumulatedCreditedBalancesAmount = 0;
let cumulativeCommissionYieldCounter = 0;
let corePlatformWalletBalanceAmount = 0;
let localFeedEntryRecords = [];
const internalTierHeadroomMatrixCaps = { saving: 100000, current: 400000, corporate: 800000 };
const STORAGE_KEYS = {
    registeredUser: "eagleRegisteredUser",
    activeUser: "eagleActiveUser",
    selectedTier: "eagleSelectedTier",
    bankData: "eagleBankData",
    withdrawalMode: "eagleWithdrawalMode",
    targetReceiptStore: "eagleTargetReceiptStore",
    localState: "eagleLocalAppState"
};
const DEFAULT_LOCAL_APP_STATE = {
    lastView: "view-page1",
    selectedTier: null,
    walletBalance: 0,
    totalCredited: 0,
    totalCommission: 0,
    feedEntries: [],
    receiptData: null
};

function getStorageItem(storageKey) {
    try {
        return window.localStorage.getItem(storageKey);
    } catch (storageError) {
        console.warn("Local storage is not available.", storageError);
        return null;
    }
}

function setStorageItem(storageKey, storageValue) {
    try {
        window.localStorage.setItem(storageKey, storageValue);
        return true;
    } catch (storageError) {
        console.warn("Could not save to local storage.", storageError);
        return false;
    }
}

function removeStorageItem(storageKey) {
    try {
        window.localStorage.removeItem(storageKey);
    } catch (storageError) {
        console.warn("Could not remove local storage item.", storageError);
    }
}

function parseStorageJson(storageKey, fallbackValue = null) {
    const storedValue = getStorageItem(storageKey);
    if (!storedValue) return fallbackValue;
    try {
        return JSON.parse(storedValue);
    } catch (storageError) {
        removeStorageItem(storageKey);
        return fallbackValue;
    }
}

function saveStorageJson(storageKey, storageValue) {
    return setStorageItem(storageKey, JSON.stringify(storageValue));
}

function readLocalAppState() {
    const savedState = parseStorageJson(STORAGE_KEYS.localState, {}) || {};
    return {
        ...DEFAULT_LOCAL_APP_STATE,
        ...savedState,
        feedEntries: Array.isArray(savedState.feedEntries) ? savedState.feedEntries.slice(0, 25) : [],
        receiptData: savedState.receiptData || null
    };
}

function patchLocalAppState(partialState) {
    const nextState = {
        ...readLocalAppState(),
        ...partialState
    };
    saveStorageJson(STORAGE_KEYS.localState, nextState);
    return nextState;
}

function toStoredNumber(value, fallbackValue = 0) {
    const parsedValue = Number(value);
    return Number.isFinite(parsedValue) ? parsedValue : fallbackValue;
}

function saveDashboardSnapshot(extraState = {}) {
    patchLocalAppState({
        selectedTier: currentLimitAllocationCode,
        walletBalance: corePlatformWalletBalanceAmount,
        totalCredited: accumulatedCreditedBalancesAmount,
        totalCommission: cumulativeCommissionYieldCounter,
        feedEntries: localFeedEntryRecords,
        ...extraState
    });
}

function formatRupeeValue(amount) {
    const rounded = Math.round(Number(amount) || 0);
    return rounded === 0 ? "₹0.00" : `₹${rounded.toLocaleString()}`;
}

function formatReceiptTimestamp(date) {
    const day = String(date.getDate()).padStart(2, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const year = date.getFullYear();
    const hours = date.getHours();
    const minutes = String(date.getMinutes()).padStart(2, "0");
    const suffix = hours >= 12 ? "PM" : "AM";
    const hour12 = hours % 12 || 12;
    return `${day}-${month}-${year}, ${String(hour12).padStart(2, "0")}:${minutes} ${suffix}`;
}

function formatHeaderBalanceValue(amount) {
    const formattedValue = formatRupeeValue(amount);
    return formattedValue === "₹0.00" ? "₹0" : formattedValue;
}

function sanitizeUtrValue(inputElement) {
    if (!inputElement) return "";
    const sanitizedValue = inputElement.value.replace(/\D/g, "").slice(0, 12);
    inputElement.value = sanitizedValue;
    return sanitizedValue;
}

function syncHeaderUserGreeting() {
    const greetingNode = document.getElementById("greetUser");
    if (!greetingNode) return;
    const activeUserRecord = databaseSessionProfileRecord || parseStorageJson(STORAGE_KEYS.activeUser, null) || parseStorageJson(STORAGE_KEYS.registeredUser, null);
    const username = activeUserRecord && activeUserRecord.username ? activeUserRecord.username : "";
    greetingNode.textContent = username ? username.toUpperCase() : "GUEST USER";
}

function showHeaderWallet() {
    const walletWidget = document.getElementById("headerWallet");
    if (!walletWidget) return;
    walletWidget.classList.remove("hidden-element");
    const walletValueNode = document.getElementById("walletBalanceDisplay");
    if (walletValueNode) {
        walletValueNode.textContent = formatHeaderBalanceValue(corePlatformWalletBalanceAmount);
    }
}

function resetHeaderWalletDisplay() {
    const walletWidget = document.getElementById("headerWallet");
    if (walletWidget) walletWidget.classList.remove("hidden-element");
    const walletValueNode = document.getElementById("walletBalanceDisplay");
    if (walletValueNode) {
        walletValueNode.textContent = "₹0";
    }
}

document.addEventListener("DOMContentLoaded", () => {
    buildUpiDeepLinksGrid();
    const footerNode = document.getElementById("appFooter");
    const walletWidget = document.getElementById("headerWallet");
    if (footerNode) footerNode.style.display = "flex";
    if (walletWidget) walletWidget.classList.remove("hidden-element");
    syncHeaderUserGreeting();
    const utrInputPage7 = document.getElementById("p7-utr");
    const utrInputPage11 = document.getElementById("p11-utr");
    if (utrInputPage7) {
        utrInputPage7.addEventListener("input", () => sanitizeUtrValue(utrInputPage7));
    }
    if (utrInputPage11) {
        utrInputPage11.addEventListener("input", () => sanitizeUtrValue(utrInputPage11));
    }
    updateHeaderPageLabel("view-page1");
    updateHeaderBackButtonVisibility("view-page1");
    if (!restoreSessionContextEnvironment()) {
        centralViewHistoryStack = ["view-page1"];
        switchView("view-page1", false);
    }

    const premiumLoader = document.getElementById("premiumLoader");
    if (premiumLoader) {
        window.setTimeout(() => {
            premiumLoader.classList.add("is-hidden");
        }, 1200);
    }
});

function updateHeaderBackButtonVisibility(activeViewId) {
    const backButtonNode = document.getElementById("headerBackBtn");
    if (!backButtonNode) return;
    backButtonNode.classList.remove("hidden-element");
}

function updateHeaderPageLabel(activeViewId) {
    const pageLabelNode = document.getElementById("headerPageLabel");
    if (!pageLabelNode) return;
    const pageLabelMap = {
        "view-page1": "REGISTER",
        "view-page2": "LOGIN",
        "view-page3": "RULES",
        "view-page4": "ACCOUNT TYPE",
        "view-page5": "BANK LINK",
        "view-page6": "VERIFY",
        "view-page6-atm": "ATM VERIFY",
        "view-page6-net": "NET VERIFY",
        "view-page7": "PAYMENT VERIFY",
        "view-page8": "DASHBOARD",
        "view-page9": "WITHDRAW",
        "view-page10": "DESTINATION",
        "view-page11": "TAX CHARGE",
        "view-page12": "RECEIPT",
        "view-profile": "PROFILE",
        "view-support": "HELP",
        "view-bonus": "REWARDS"
    };
    pageLabelNode.textContent = pageLabelMap[activeViewId] || "PORTAL";
}

function switchView(targetViewId, storeInHistory = true) {
    document.querySelectorAll(".portal-view-view").forEach(panel => panel.classList.remove("active"));
    const targetElementNode = document.getElementById(targetViewId);
    if (!targetElementNode) return;
    targetElementNode.classList.add("active");
    if (storeInHistory) {
        centralViewHistoryStack.push(targetViewId);
    }
    updateHeaderBackButtonVisibility(targetViewId);
    updateHeaderPageLabel(targetViewId);
    window.scrollTo({ top: 0, behavior: "instant" });
    const navigationFooterTray = document.getElementById("appFooter");
    if (navigationFooterTray) {
        navigationFooterTray.style.display = "flex";
    }
    patchLocalAppState({ lastView: targetViewId });
}

function navigateBack() {
    const activeViewId = document.querySelector('.portal-view-view.active')?.id || "view-page1";
    if (activeViewId === "view-page1") {
        if (centralViewHistoryStack.includes("view-page2")) {
            switchView("view-page2", false);
            return;
        }
        returnToRegistrationView();
        return;
    }
    if (centralViewHistoryStack.length > 1) {
        centralViewHistoryStack.pop();
        const fallbackTargetViewId = centralViewHistoryStack[centralViewHistoryStack.length - 1];
        if (fallbackTargetViewId !== 'view-page8' && realtimeTickerLoopEngine) {
            clearInterval(realtimeTickerLoopEngine);
            isDataStreamEngineRunning = false;
            updateStatusBadgeStyle(false);
        }
        switchView(fallbackTargetViewId, false);
    } else {
        returnToRegistrationView();
    }
}

function returnToRegistrationView() {
    centralViewHistoryStack = ["view-page1"];
    switchView("view-page1", false);
}

function renderSystemToastAlert(messageTextString) {
    const activeToastBanner = document.querySelector(".custom-app-toast");
    if (activeToastBanner) activeToastBanner.remove();
    const toastNodeBoxElement = document.createElement("div");
    toastNodeBoxElement.className = "custom-app-toast";
    toastNodeBoxElement.innerHTML = messageTextString;
    toastNodeBoxElement.style.cssText = `position: fixed; top: 92px; left: 50%; transform: translateX(-50%); background: #111315; color: #FFFFFF; border: 1px solid #E2B13C; padding: 10px 18px; border-radius: 10px; font-size: 11px; font-weight: 700; z-index: 10000; box-shadow: 0 16px 40px rgba(0,0,0,0.65); text-align: center; width: 86%; max-width: 360px; opacity: 1;`;
    document.body.appendChild(toastNodeBoxElement);
    setTimeout(() => {
        toastNodeBoxElement.style.opacity = "0";
        setTimeout(() => toastNodeBoxElement.remove(), 300);
    }, 2200);
}

function triggerOverlayTimer(durationSeconds, statusString, completionCallback) {
    const modalViewOverlayBackground = document.getElementById("timerOverlay");
    const counterDigitsBox = document.getElementById("countdownDigits");
    const statusLabelBox = document.getElementById("overlayStatusText");
    const circularSvgGraphicNode = document.querySelector(".progress-ring-circle");
    if (!modalViewOverlayBackground || !counterDigitsBox || !statusLabelBox || !circularSvgGraphicNode) return;
    statusLabelBox.textContent = statusString;
    counterDigitsBox.textContent = durationSeconds;
    modalViewOverlayBackground.style.display = "flex";
    let ticksRemainingCount = durationSeconds;
    circularSvgGraphicNode.style.strokeDashoffset = "0";
    const clockIntervalTimer = setInterval(() => {
        ticksRemainingCount -= 1;
        counterDigitsBox.textContent = ticksRemainingCount;
        const completionFraction = ticksRemainingCount / durationSeconds;
        circularSvgGraphicNode.style.strokeDashoffset = `${376.99 * (1 - completionFraction)}`;
        if (ticksRemainingCount <= 0) {
            clearInterval(clockIntervalTimer);
            modalViewOverlayBackground.style.display = "none";
            if (completionCallback) completionCallback();
        }
    }, 1000);
}

function processPage1() {
    const mobile = document.getElementById("p1-mobile").value.trim();
    const email = document.getElementById("p1-email").value.trim();
    const username = document.getElementById("p1-username").value.trim();
    const password = document.getElementById("p1-pass").value;
    const confirmPassword = document.getElementById("p1-confpass").value;
    if (!mobile || !email || !username || !password || !confirmPassword) {
        return renderSystemToastAlert("Please fill all fields.");
    }
    if (password !== confirmPassword) {
        return renderSystemToastAlert("Passwords do not match.");
    }
    const clientPayloadObject = { mobile, email, username, password };
    saveStorageJson(STORAGE_KEYS.registeredUser, clientPayloadObject);
    syncHeaderUserGreeting();
    renderSystemToastAlert("Account created.");
    switchView("view-page2");
}

function processPage2() {
    const mobile = document.getElementById("p2-mobile").value.trim();
    const username = document.getElementById("p2-username").value.trim();
    const password = document.getElementById("p2-pass").value;
    const userParsedRecord = parseStorageJson(STORAGE_KEYS.registeredUser, null);
    if (!userParsedRecord) return renderSystemToastAlert("No registered account found.");
    if (userParsedRecord.mobile === mobile && userParsedRecord.username === username && userParsedRecord.password === password) {
        databaseSessionProfileRecord = userParsedRecord;
        saveStorageJson(STORAGE_KEYS.activeUser, userParsedRecord);
        syncHeaderUserGreeting();
        showHeaderWallet();
        saveDashboardSnapshot({ lastView: "view-page3" });
        renderSystemToastAlert("Login successful.");
        switchView("view-page3");
    } else {
        renderSystemToastAlert("Invalid login details.");
    }
}

function processPage3() {
    if (!document.getElementById("p3-check").checked) {
        return renderSystemToastAlert("Please accept the rules.");
    }
    switchView("view-page4");
}

function selectTier(tierCodeKeyString) {
    currentLimitAllocationCode = tierCodeKeyString;
    setStorageItem(STORAGE_KEYS.selectedTier, tierCodeKeyString);
    saveDashboardSnapshot();
    switchView("view-page5");
}

function handleFileSelection(fileInputElement, statusIndicatorId, statusText = "Image Selected") {
    const badgeLabelNode = document.getElementById(statusIndicatorId);
    if (!badgeLabelNode) return;
    badgeLabelNode.innerHTML = `<i class="fas fa-circle-check"></i> ${statusText}`;
    badgeLabelNode.style.display = fileInputElement.files.length > 0 ? "inline-flex" : "none";
}

function setInputValue(inputId, value) {
    const inputNode = document.getElementById(inputId);
    if (inputNode && value) inputNode.value = value;
}

function populateBankSummaryFromStorage() {
    const savedBankPayloadRecord = parseStorageJson(STORAGE_KEYS.bankData, {}) || {};
    const bankName = savedBankPayloadRecord.bank ? savedBankPayloadRecord.bank.toUpperCase() : "N/A";
    const accountNumber = savedBankPayloadRecord.acc || "N/A";
    const ifscCode = savedBankPayloadRecord.ifsc ? savedBankPayloadRecord.ifsc.toUpperCase() : "N/A";
    const holderName = savedBankPayloadRecord.holder ? savedBankPayloadRecord.holder.toUpperCase() : "N/A";

    const p7Bank = document.getElementById("p7-live-bank");
    const p7Acc = document.getElementById("p7-live-acc");
    const p7Ifsc = document.getElementById("p7-live-ifsc");
    if (p7Bank) p7Bank.textContent = bankName;
    if (p7Acc) p7Acc.textContent = accountNumber;
    if (p7Ifsc) p7Ifsc.textContent = ifscCode;

    const dashBank = document.getElementById("dash-bank");
    const dashHolder = document.getElementById("dash-holder");
    const dashIfsc = document.getElementById("dash-ifsc");
    const dashAcc = document.getElementById("dash-acc");
    if (dashBank) dashBank.textContent = bankName;
    if (dashHolder) dashHolder.textContent = holderName;
    if (dashIfsc) dashIfsc.textContent = ifscCode;
    if (dashAcc) {
        dashAcc.textContent = savedBankPayloadRecord.acc ? `XXXXXXXX${savedBankPayloadRecord.acc.slice(-4)}` : "N/A";
    }

    setInputValue("p5-accnum", savedBankPayloadRecord.acc);
    setInputValue("p5-ifsc", savedBankPayloadRecord.ifsc);
    setInputValue("p5-holder", savedBankPayloadRecord.holder);
    setInputValue("p5-bank", savedBankPayloadRecord.bank);
    setInputValue("p5-contact", savedBankPayloadRecord.contact);
}

function processPage5() {
    const acc = document.getElementById("p5-accnum").value.trim();
    const ifsc = document.getElementById("p5-ifsc").value.trim();
    const holder = document.getElementById("p5-holder").value.trim();
    const bank = document.getElementById("p5-bank").value.trim();
    const contact = document.getElementById("p5-contact").value.trim();
    const screenshotCount = document.getElementById("p5-file-input").files.length;
    if (!acc || !ifsc || !holder || !bank || !contact || !screenshotCount) {
        return renderSystemToastAlert("Fill all bank fields and upload a screenshot.");
    }
    const databaseBankPayload = { acc, ifsc, holder, bank, contact };
    saveStorageJson(STORAGE_KEYS.bankData, databaseBankPayload);
    triggerOverlayTimer(4, "CHECKING BANK DETAILS...", () => {
        renderSystemToastAlert("Bank account linked.");
        populateBankSummaryFromStorage();
        switchView("view-page6");
    });
}

function selectDebitPath(typeKeyString) {
    if (typeKeyString === 'atm') {
        document.getElementById("path-atm").checked = true;
    } else {
        document.getElementById("path-net").checked = true;
    }
}

function processPage6() {
    if (document.getElementById("path-atm").checked) {
        switchView("view-page6-atm");
    } else if (document.getElementById("path-net").checked) {
        switchView("view-page6-net");
    } else {
        renderSystemToastAlert("Choose a verification mode.");
    }
}

function verifyDebitSubPath(successMessageTextString) {
    triggerOverlayTimer(4, "VERIFYING MODE...", () => {
        renderSystemToastAlert(successMessageTextString);
        switchView("view-page7");
    });
}

function buildUpiDeepLinksGrid() {
    const containers = [
        { containerId: "p7-upi-apps", amount: 499 },
        { containerId: "p11-upi-apps", amount: 199 }
    ];
    const apps = [
        { name: "PhonePe", scheme: "phonepe://pay?" },
        { name: "Paytm", scheme: "paytmmp://pay?" },
        { name: "Google Pay", scheme: "tez://upi/pay?" }
    ];

    containers.forEach(({ containerId, amount }) => {
        const wrapGridNode = document.getElementById(containerId);
        if (!wrapGridNode) return;
        wrapGridNode.innerHTML = "";
        apps.forEach(app => {
            const layoutItem = document.createElement("div");
            layoutItem.className = "upi-app-node";
            layoutItem.innerHTML = `${app.name}`;
            layoutItem.onclick = () => {
                const deepLink = `${app.scheme}pa=eaglepy0@ptyes&pn=EAGLE-PAY&am=${amount}&cu=INR&tn=EAGLE-PAY%20Payment`;
                renderSystemToastAlert(`Opening ${app.name}...`);
                window.location.href = deepLink;
            };
            wrapGridNode.appendChild(layoutItem);
        });
    });
}

function copyUpiText(elementStringId) {
    const textValueString = document.getElementById(elementStringId).textContent;
    if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(textValueString)
            .then(() => renderSystemToastAlert("UPI ID copied."))
            .catch(() => copyTextWithFallback(textValueString));
        return;
    }
    copyTextWithFallback(textValueString);
}

function copyTextWithFallback(textValueString) {
    const helperInput = document.createElement("textarea");
    helperInput.value = textValueString;
    helperInput.setAttribute("readonly", "");
    helperInput.style.position = "fixed";
    helperInput.style.left = "-9999px";
    document.body.appendChild(helperInput);
    helperInput.select();
    try {
        document.execCommand("copy");
        renderSystemToastAlert("UPI ID copied.");
    } catch (copyError) {
        renderSystemToastAlert("Copy failed. Select the UPI ID manually.");
    }
    helperInput.remove();
}

function processPage7() {
    const utrInput = document.getElementById("p7-utr");
    const utr = sanitizeUtrValue(utrInput);
    const proofUploader = document.getElementById("p7-file-input");
    const proofScreenshotAttached = proofUploader ? proofUploader.files.length : 0;
    if (!/^\d{12}$/.test(utr) || !proofScreenshotAttached) {
        return renderSystemToastAlert("Enter a valid 12-digit UTR and upload the payment screenshot.");
    }
    triggerOverlayTimer(4, "CONFIRMING PAYMENT...", () => {
        renderSystemToastAlert("Payment confirmed.");
        corePlatformWalletBalanceAmount = 499;
        saveDashboardSnapshot();
        showHeaderWallet();
        refreshGlobalWalletValueDisplays();
        populateDashboardMetadataCards();
        switchView("view-page8");
    });
}

function populateDashboardMetadataCards() {
    const savedBankPayloadRecord = parseStorageJson(STORAGE_KEYS.bankData, {}) || {};
    document.getElementById("dash-bank").textContent = savedBankPayloadRecord.bank ? savedBankPayloadRecord.bank.toUpperCase() : "N/A";
    document.getElementById("dash-holder").textContent = savedBankPayloadRecord.holder ? savedBankPayloadRecord.holder.toUpperCase() : "N/A";
    document.getElementById("dash-ifsc").textContent = savedBankPayloadRecord.ifsc ? savedBankPayloadRecord.ifsc.toUpperCase() : "N/A";
    if (savedBankPayloadRecord.acc) {
        document.getElementById("dash-acc").textContent = `XXXXXXXX${savedBankPayloadRecord.acc.slice(-4)}`;
    } else {
        document.getElementById("dash-acc").textContent = "N/A";
    }
}

function renderTransactionFeedEntries(entriesList = localFeedEntryRecords) {
    const feedScrollerContainerWall = document.getElementById("liveTxFeedWall");
    if (!feedScrollerContainerWall) return;
    feedScrollerContainerWall.innerHTML = "";
    if (!entriesList.length) {
        feedScrollerContainerWall.innerHTML = `
            <div class="tx-placeholder-text">
                <i class="fas fa-play-circle inline-icon-block"></i>
                Press START to show live updates.
            </div>
        `;
        return;
    }
    entriesList.forEach(entryRecord => {
        const entryRowNodeBlock = document.createElement("div");
        entryRowNodeBlock.className = "tx-stream-node";
        entryRowNodeBlock.innerHTML = `<strong>+ ${formatRupeeValue(entryRecord.amount)} received</strong><span>${entryRecord.timestamp} via ${entryRecord.source}</span>`;
        feedScrollerContainerWall.appendChild(entryRowNodeBlock);
    });
}

function rememberTransactionFeedEntry(amount, timestamp, source) {
    localFeedEntryRecords.unshift({ amount, timestamp, source });
    localFeedEntryRecords = localFeedEntryRecords.slice(0, 25);
    renderTransactionFeedEntries();
    saveDashboardSnapshot();
}

function launchAutomatedPipelineDataStream() {
    if (realtimeTickerLoopEngine) clearInterval(realtimeTickerLoopEngine);
    const feedScrollerContainerWall = document.getElementById("liveTxFeedWall");
    if (feedScrollerContainerWall && feedScrollerContainerWall.querySelector(".tx-placeholder-text")) {
        feedScrollerContainerWall.innerHTML = "";
    }
    const systemSources = ["IMPS CORE", "UPI GATEWAY", "BANK CHANNEL", "NET TRANSFER", "PAYMENT NODE"];
    function streamCycleTimerLoop() {
        if (!isDataStreamEngineRunning) return;
        const limitCap = internalTierHeadroomMatrixCaps[currentLimitAllocationCode || "saving"];
        if (accumulatedCreditedBalancesAmount >= limitCap) {
            clearInterval(realtimeTickerLoopEngine);
            updateStatusBadgeStyle(false);
            renderSystemToastAlert("Daily limit reached.");
            return;
        }
        let minVal = 200, maxVal = 1100;
        if (currentLimitAllocationCode === 'current') { minVal = 400; maxVal = 1700; }
        else if (currentLimitAllocationCode === 'corporate') { minVal = 600; maxVal = 2300; }
        let randomAmount = Math.floor(Math.random() * (maxVal - minVal + 1)) + minVal;
        if (accumulatedCreditedBalancesAmount + randomAmount > limitCap) {
            randomAmount = limitCap - accumulatedCreditedBalancesAmount;
        }
        accumulatedCreditedBalancesAmount += randomAmount;
        cumulativeCommissionYieldCounter = Math.floor(accumulatedCreditedBalancesAmount * 0.032);
        corePlatformWalletBalanceAmount = 499 + cumulativeCommissionYieldCounter;
        document.getElementById("dashTotalCredited").textContent = formatRupeeValue(accumulatedCreditedBalancesAmount);
        document.getElementById("dashTotalComm").textContent = formatRupeeValue(cumulativeCommissionYieldCounter);
        refreshGlobalWalletValueDisplays();
        const clockTimestamp = new Date();
        const timeStringFormatted = `${clockTimestamp.getDate().toString().padStart(2, "0")}-${(clockTimestamp.getMonth() + 1).toString().padStart(2, "0")}-${clockTimestamp.getFullYear()} ${clockTimestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}`;
        const source = systemSources[Math.floor(Math.random() * systemSources.length)];
        rememberTransactionFeedEntry(randomAmount, timeStringFormatted, source);
        if (navigator.vibrate) navigator.vibrate(40);
        const nextLoopDelayTimePeriod = (Math.floor(Math.random() * 5) + 3) * 1000;
        clearInterval(realtimeTickerLoopEngine);
        realtimeTickerLoopEngine = setInterval(streamCycleTimerLoop, nextLoopDelayTimePeriod);
    }
    realtimeTickerLoopEngine = setInterval(streamCycleTimerLoop, 1500);
}

function updateStatusBadgeStyle(isRunningModeActiveState) {
    const statusBoxContainer = document.getElementById("panelStatusIndicator");
    if (!statusBoxContainer) return;
    if (isRunningModeActiveState) {
        statusBoxContainer.innerHTML = '<span class="status-pulse-dot dot-green"></span> <strong class="text-success" id="txtStatusLabel">RUNNING</strong>';
    } else {
        statusBoxContainer.innerHTML = '<span class="status-pulse-dot dot-red"></span> <strong class="text-danger" id="txtStatusLabel">STOPPED</strong>';
    }
}

function controlPanel(commandDirectiveStringAction) {
    if (commandDirectiveStringAction === 'run') {
        const boundaryMaxCeilingLimit = internalTierHeadroomMatrixCaps[currentLimitAllocationCode || "saving"];
        if (accumulatedCreditedBalancesAmount >= boundaryMaxCeilingLimit) {
            return renderSystemToastAlert("Daily limit already reached.");
        }
        if (!isDataStreamEngineRunning) {
            isDataStreamEngineRunning = true;
            updateStatusBadgeStyle(true);
            launchAutomatedPipelineDataStream();
        }
    } else {
        isDataStreamEngineRunning = false;
        updateStatusBadgeStyle(false);
        if (realtimeTickerLoopEngine) clearInterval(realtimeTickerLoopEngine);
    }
}

function refreshGlobalWalletValueDisplays() {
    const targetIdDisplaysList = ["walletBalanceDisplay", "btnPage10Withdraw", "btnPage11FinalWithdraw"];
    targetIdDisplaysList.forEach(targetId => {
        const viewNodeElement = document.getElementById(targetId);
        if (!viewNodeElement) return;
        if (targetId.startsWith("btn")) {
            viewNodeElement.innerHTML = `WITHDRAW TOTAL: ${formatRupeeValue(corePlatformWalletBalanceAmount)} →`;
        } else {
            viewNodeElement.textContent = formatHeaderBalanceValue(corePlatformWalletBalanceAmount);
        }
    });
}

function triggerFooterView(routingTargetKeyString) {
    document.querySelectorAll(".persistent-sticky-bottom-navbar-navigation .footer-nav-item").forEach(item => item.classList.remove("active-nav"));
    const matchingMapIndexPills = { profile: 'foot-nav-dash', support: 'foot-nav-help', bonus: 'foot-nav-vault', withdraw: 'foot-nav-with' };
    const targetedPillFooterId = matchingMapIndexPills[routingTargetKeyString];
    if (document.getElementById(targetedPillFooterId)) {
        document.getElementById(targetedPillFooterId).classList.add("active-nav");
    }
    if (routingTargetKeyString === 'profile') {
        const activeProfileSession = databaseSessionProfileRecord || {};
        const activeBankPayload = parseStorageJson(STORAGE_KEYS.bankData, {}) || {};
        document.getElementById("prof-user").textContent = activeProfileSession.username ? activeProfileSession.username.toUpperCase() : "N/A";
        document.getElementById("prof-mobile").textContent = activeProfileSession.mobile || "N/A";
        document.getElementById("prof-email").textContent = activeProfileSession.email ? activeProfileSession.email.toUpperCase() : "N/A";
        document.getElementById("prof-bank-acc").textContent = activeBankPayload.acc || "N/A";
        document.getElementById("prof-bank-name").textContent = activeBankPayload.bank ? activeBankPayload.bank.toUpperCase() : "N/A";
        switchView("view-profile");
    } else if (routingTargetKeyString === 'support') {
        switchView("view-support");
    } else if (routingTargetKeyString === 'bonus') {
        switchView("view-bonus");
    } else if (routingTargetKeyString === 'withdraw') {
        switchView("view-page9");
    }
}

function selectWithdrawalPath(methodCodeKeyString) {
    setStorageItem(STORAGE_KEYS.withdrawalMode, methodCodeKeyString);
    patchLocalAppState({ withdrawalMode: methodCodeKeyString });
    switchView("view-page10");
}

function processPage10() {
    const acc = document.getElementById("p10-accnum").value.trim();
    const holder = document.getElementById("p10-holder").value.trim();
    const ifsc = document.getElementById("p10-ifsc").value.trim();
    const bank = document.getElementById("p10-bank").value.trim();
    if (!acc || !holder || !ifsc || !bank) {
        return renderSystemToastAlert("Enter all destination bank details.");
    }
    const receiptCacheStructurePayload = { acc, holder, ifsc, bank };
    saveStorageJson(STORAGE_KEYS.targetReceiptStore, receiptCacheStructurePayload);
    switchView("view-page11");
}

function processPage11() {
    const utrInput = document.getElementById("p11-utr");
    const utr = sanitizeUtrValue(utrInput);
    const validationUploader = document.getElementById("p11-file-input");
    const validationTaxSlipScreenshotAttached = validationUploader ? validationUploader.files.length : 0;
    if (!/^\d{12}$/.test(utr) || !validationTaxSlipScreenshotAttached) {
        return renderSystemToastAlert("Enter a valid 12-digit UTR and upload the fee screenshot.");
    }
    const paidAmountForReceipt = corePlatformWalletBalanceAmount;
    triggerOverlayTimer(4, "SENDING PAYMENT...", () => {
        try {
            const audioContextNode = new (window.AudioContext || window.webkitAudioContext)();
            const sweepOscillator = audioContextNode.createOscillator();
            const gainControllerNode = audioContextNode.createGain();
            sweepOscillator.type = "sine";
            sweepOscillator.frequency.setValueAtTime(950, audioContextNode.currentTime);
            gainControllerNode.gain.setValueAtTime(0.12, audioContextNode.currentTime);
            sweepOscillator.connect(gainControllerNode);
            gainControllerNode.connect(audioContextNode.destination);
            sweepOscillator.start();
            sweepOscillator.stop(audioContextNode.currentTime + 0.18);
        } catch (audioError) {
            console.log("Audio not available.");
        }
        resetHeaderWalletDisplay();
        renderSystemToastAlert("Payment sent.");
        generateDigitalVoucherReceiptSheetCard(paidAmountForReceipt);
    });
}

function generateDigitalVoucherReceiptSheetCard(paidAmountForReceipt = corePlatformWalletBalanceAmount) {
    const randomReferenceTxIdValueString = "TXN" + Math.floor(100000000000 + Math.random() * 900000000000);
    const destinationEndpointReceiptMetadata = parseStorageJson(STORAGE_KEYS.targetReceiptStore, {}) || {};
    const runtimeClockClock = new Date();
    const receiptTimestampParts = buildReceiptTimestampParts(runtimeClockClock);
    const receiptData = {
        txid: randomReferenceTxIdValueString,
        amount: paidAmountForReceipt,
        acc: destinationEndpointReceiptMetadata.acc || "N/A",
        ifsc: destinationEndpointReceiptMetadata.ifsc || "N/A",
        bank: destinationEndpointReceiptMetadata.bank || "N/A",
        mode: getStorageItem(STORAGE_KEYS.withdrawalMode) || "N/A",
        time: receiptTimestampParts.timeLabel,
        liveDate: receiptTimestampParts.liveDateLabel
    };
    renderReceiptData(receiptData);
    corePlatformWalletBalanceAmount = 0;
    refreshGlobalWalletValueDisplays();
    saveDashboardSnapshot({ receiptData, walletBalance: 0, lastView: "view-page12" });
    switchView("view-page12");
}

function buildReceiptTimestampParts(dateValue = new Date()) {
    const hours = dateValue.getHours();
    const minutes = String(dateValue.getMinutes()).padStart(2, "0");
    const suffix = hours >= 12 ? "PM" : "AM";
    const hour12 = hours % 12 || 12;
    const day = String(dateValue.getDate()).padStart(2, "0");
    const month = String(dateValue.getMonth() + 1).padStart(2, "0");
    const year = dateValue.getFullYear();
    return {
        timeLabel: `${String(hour12).padStart(2, "0")}:${minutes} ${suffix}`,
        dateLabel: `${day}/${month}/${year}`,
        liveDateLabel: `EAGLE-PAY RECEIPT\n${String(hour12).padStart(2, "0")}:${minutes} ${suffix}\n${day}/${month}/${year}`
    };
}

function renderReceiptData(receiptData) {
    if (!receiptData) return;
    const receiptTimestampParts = buildReceiptTimestampParts(new Date());
    document.getElementById("rcpt-txid").textContent = receiptData.txid || "N/A";
    document.getElementById("rcpt-amount").textContent = formatRupeeValue(receiptData.amount);
    document.getElementById("rcpt-acc").textContent = receiptData.acc || "N/A";
    document.getElementById("rcpt-ifsc").textContent = receiptData.ifsc || "N/A";
    document.getElementById("rcpt-bank").textContent = receiptData.bank || "N/A";
    document.getElementById("rcpt-mode").textContent = receiptData.mode || "N/A";
    document.getElementById("rcpt-time").textContent = receiptTimestampParts.timeLabel;
    const liveDateLabel = document.getElementById("rcpt-live-date");
    if (liveDateLabel) {
        liveDateLabel.textContent = receiptData.liveDate || receiptTimestampParts.liveDateLabel;
    }
}

function closeAndResetApp() {
    if (realtimeTickerLoopEngine) clearInterval(realtimeTickerLoopEngine);
    isDataStreamEngineRunning = false;
    accumulatedCreditedBalancesAmount = 0;
    cumulativeCommissionYieldCounter = 0;
    corePlatformWalletBalanceAmount = 0;
    localFeedEntryRecords = [];
    centralViewHistoryStack = [];
    removeStorageItem(STORAGE_KEYS.activeUser);
    removeStorageItem(STORAGE_KEYS.bankData);
    removeStorageItem(STORAGE_KEYS.targetReceiptStore);
    removeStorageItem(STORAGE_KEYS.selectedTier);
    removeStorageItem(STORAGE_KEYS.withdrawalMode);
    removeStorageItem(STORAGE_KEYS.localState);
    document.querySelectorAll("input").forEach(inputElement => {
        if (inputElement.type === 'checkbox' || inputElement.type === 'radio') {
            inputElement.checked = false;
        } else {
            inputElement.value = "";
        }
    });
    document.querySelectorAll(".uploader-file-success-badge").forEach(el => el.style.display = "none");
    document.getElementById("dashTotalCredited").textContent = "₹0.00";
    document.getElementById("dashTotalComm").textContent = "₹0.00";
    document.getElementById("walletBalanceDisplay").textContent = "₹0.00";
    document.getElementById("greetUser").textContent = "GUEST USER";
    updateStatusBadgeStyle(false);
    const walletWidget = document.getElementById("headerWallet");
    if (walletWidget) walletWidget.classList.remove("hidden-element");
    centralViewHistoryStack.push("view-page1");
    switchView("view-page1", false);
}

function restoreSessionContextEnvironment() {
    const activeUserRecord = parseStorageJson(STORAGE_KEYS.activeUser, null);
    if (!activeUserRecord) {
        hydrateSavedPublicFormData();
        return false;
    }

    const savedState = readLocalAppState();
    databaseSessionProfileRecord = activeUserRecord;
    syncHeaderUserGreeting();
    currentLimitAllocationCode = getStorageItem(STORAGE_KEYS.selectedTier) || savedState.selectedTier;
    accumulatedCreditedBalancesAmount = toStoredNumber(savedState.totalCredited);
    cumulativeCommissionYieldCounter = toStoredNumber(savedState.totalCommission);
    corePlatformWalletBalanceAmount = toStoredNumber(savedState.walletBalance);
    localFeedEntryRecords = Array.isArray(savedState.feedEntries) ? savedState.feedEntries.slice(0, 25) : [];

    hydrateSavedPublicFormData();
    populateBankSummaryFromStorage();
    document.getElementById("dashTotalCredited").textContent = formatRupeeValue(accumulatedCreditedBalancesAmount);
    document.getElementById("dashTotalComm").textContent = formatRupeeValue(cumulativeCommissionYieldCounter);
    renderTransactionFeedEntries();
    renderReceiptData(savedState.receiptData);
    updateStatusBadgeStyle(false);
    showHeaderWallet();
    refreshGlobalWalletValueDisplays();
    const lastView = document.getElementById(savedState.lastView) ? savedState.lastView : "view-page3";
    centralViewHistoryStack = lastView === "view-page1" ? ["view-page1"] : ["view-page1", lastView];
    switchView(lastView, false);
    return true;
}

function hydrateSavedPublicFormData() {
    const registeredUserRecord = parseStorageJson(STORAGE_KEYS.registeredUser, null);
    if (registeredUserRecord) {
        setInputValue("p2-mobile", registeredUserRecord.mobile);
        setInputValue("p2-username", registeredUserRecord.username);
    }

    const targetReceiptRecord = parseStorageJson(STORAGE_KEYS.targetReceiptStore, {}) || {};
    setInputValue("p10-accnum", targetReceiptRecord.acc);
    setInputValue("p10-holder", targetReceiptRecord.holder);
    setInputValue("p10-ifsc", targetReceiptRecord.ifsc);
    setInputValue("p10-bank", targetReceiptRecord.bank);
}
