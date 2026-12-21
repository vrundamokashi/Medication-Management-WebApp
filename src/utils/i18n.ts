export type LanguageCode = 'en' | 'kn';

export const translations: Record<LanguageCode, Record<string, string>> = {
  en: {
    appName: 'MediCare',
    tagline: 'Smarter Medication Management. Safer Senior Care.',
    orgName: 'Anand Yatri Old Age Home, Belagavi',
    navDashboard: 'Dashboard',
    navResidents: 'Residents',
    navMedicines: 'Medicine Management',
    navSchedule: 'Medication Schedule',
    navTracking: 'Dose Tracking',
    navInventory: 'Inventory',
    navReorders: 'Reorder Requests',
    navReviews: 'Prescription Reviews',
    navHandover: 'Shift Handover',
    navNotifications: 'Notifications',
    navReports: 'Reports',
    navSettings: 'Settings',
    roleAdmin: 'Administrator',
    roleCaretaker: 'Caretaker',
    kpiResidents: 'Total Residents',
    kpiCaretakers: 'Active Caretakers',
    kpiScheduledToday: 'Scheduled Today',
    kpiGiven: 'Doses Given',
    kpiPending: 'Pending Doses',
    kpiMissed: 'Missed / Refused',
    kpiLowStock: 'Low Stock Medicines',
    kpiExpiringSoon: 'Approaching Expiry',
    kpiReviewsDue: 'Reviews Required',
    markGiven: 'Mark Given',
    markMissed: 'Mark Missed',
    markRefused: 'Mark Refused',
    statusGiven: 'GIVEN',
    statusPending: 'PENDING',
    statusMissed: 'MISSED',
    statusRefused: 'REFUSED',
    slotMorning: 'Morning',
    slotAfternoon: 'Afternoon',
    slotEvening: 'Evening',
    slotNight: 'Night',
    voiceAssist: 'Voice Reminder',
    speakSummary: 'Speak Status Reminder',
    languageLabel: 'Interface Language',
    syncOnline: 'Online & Synchronized',
    syncOffline: 'Offline Mode (Local Queue Active)',
    syncPending: 'Waiting to Synchronize',
    addResident: 'Add Resident',
    addPrescription: 'Record Prescription',
    addStockBatch: 'Add Stock Batch',
    submitHandover: 'Submit Shift Handover',
    exportCsv: 'Export CSV',
    printPdf: 'Print / Save PDF',
    safetyNotice: 'Clinical Safety Rule: Only authorized medical prescriptions are recorded. This system never automatically alters dosages, renews courses, or marks doses as given.',
  },
  kn: {
    appName: 'ಮೆಡಿಕೇರ್ (MediCare)',
    tagline: 'ಸ್ಮಾರ್ಟ್ ಔಷಧ ನಿರ್ವಹಣೆ. ಸುರಕ್ಷಿತ ಹಿರಿಯರ ಆರೈಕೆ.',
    orgName: 'ಆನಂದ ಯಾತ್ರಿ ವೃದ್ಧಾಶ್ರಮ, ಬೆಳಗಾವಿ',
    navDashboard: 'ಡ್ಯಾಶ್‌ಬೋರ್ಡ್',
    navResidents: 'ನಿವಾಸಿಗಳು (Residents)',
    navMedicines: 'ಔಷಧ ನಿರ್ವಹಣೆ',
    navSchedule: 'ಔಷಧ ವೇಳಾಪಟ್ಟಿ',
    navTracking: 'ಡೋಸ್ ಟ್ರ್ಯಾಕಿಂಗ್',
    navInventory: 'ದಾಸ್ತಾನು (Inventory)',
    navReorders: 'ಮರು-ಆರ್ಡರ್ ವಿನಂತಿಗಳು',
    navReviews: 'ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ಪರಿಶೀಲನೆ',
    navHandover: 'ಶಿಫ್ಟ್ ಹಸ್ತಾಂತರ',
    navNotifications: 'ಸೂಚನೆಗಳು (Alerts)',
    navReports: 'ವರದಿಗಳು (Reports)',
    navSettings: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
    roleAdmin: 'ಆಡಳಿತಾಧಿಕಾರಿ (Admin)',
    roleCaretaker: 'ಆರೈಕೆದಾರರು (Caretaker)',
    kpiResidents: 'ಒಟ್ಟು ನಿವಾಸಿಗಳು',
    kpiCaretakers: 'ಒಟ್ಟು ಆರೈಕೆದಾರರು',
    kpiScheduledToday: 'ಇಂದಿನ ಔಷಧಗಳು',
    kpiGiven: 'ನೀಡಲಾದ ಡೋಸ್‌ಗಳು',
    kpiPending: 'ಬಾಕಿ ಇರುವ ಡೋಸ್‌ಗಳು',
    kpiMissed: 'ತಪ್ಪಿದ / ನಿರಾಕರಿಸಿದ',
    kpiLowStock: 'ಕಡಿಮೆ ದಾಸ್ತಾನು',
    kpiExpiringSoon: 'ಅವಧಿ ಮುಗಿಯುವ ಹಂತ',
    kpiReviewsDue: 'ಪರಿಶೀಲನೆ ಅಗತ್ಯವಿದೆ',
    markGiven: 'ನೀಡಲಾಗಿದೆ (Given)',
    markMissed: 'ತಪ್ಪಿದೆ (Missed)',
    markRefused: 'ನಿರಾಕರಿಸಲಾಗಿದೆ (Refused)',
    statusGiven: 'ನೀಡಲಾಗಿದೆ',
    statusPending: 'ಬಾಕಿ ಇದೆ',
    statusMissed: 'ತಪ್ಪಿದೆ',
    statusRefused: 'ನಿರಾಕರಿಸಲಾಗಿದೆ',
    slotMorning: 'ಬೆಳಿಗ್ಗೆ (Morning)',
    slotAfternoon: 'ಮಧ್ಯಾಹ್ನ (Afternoon)',
    slotEvening: 'ಸಂಜೆ (Evening)',
    slotNight: 'ರಾತ್ರಿ (Night)',
    voiceAssist: 'ಧ್ವನಿ ಸಹಾಯಕ',
    speakSummary: 'ಧ್ವನಿ ಜ್ಞಾಪನೆ ಕೇಳಿ',
    languageLabel: 'ಭಾಷೆ ಆಯ್ಕೆ (Language)',
    syncOnline: 'ಆನ್‌ಲೈನ್ ಮತ್ತು ಸಿಂಕ್ ಆಗಿದೆ',
    syncOffline: 'ಆಫ್‌ಲೈನ್ ಮೋಡ್ (ಸ್ಥಳೀಯ ಕ್ಯೂ)',
    syncPending: 'ಸಿಂಕ್ ಮಾಡಲು ಕಾಯುತ್ತಿದೆ',
    addResident: 'ನಿವಾಸಿ ಸೇರಿಸಿ',
    addPrescription: 'ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ದಾಖಲಿಸಿ',
    addStockBatch: 'ಹೊಸ ದಾಸ್ತಾನು ಸೇರಿಸಿ',
    submitHandover: 'ಶಿಫ್ಟ್ ಹಸ್ತಾಂತರ ಸಲ್ಲಿಸಿ',
    exportCsv: 'CSV ರಫ್ತು ಮಾಡಿ',
    printPdf: 'PDF ಮುದ್ರಿಸಿ',
    safetyNotice: 'ವೈದ್ಯಕೀಯ ಸುರಕ್ಷತಾ ನಿಯಮ: ಅಧಿಕೃತ ವೈದ್ಯರ ಸಲಹೆಯಂತೆ ಮಾತ್ರ ಔಷಧ ದಾಖಲಿಸಲಾಗುತ್ತದೆ. ಈ ವ್ಯವಸ್ಥೆಯು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಡೋಸೇಜ್ ಬದಲಾಯಿಸುವುದಿಲ್ಲ.',
  },
};

export function t(lang: LanguageCode, key: string): string {
  return translations[lang]?.[key] || translations.en[key] || key;
}

export function speakReminder(text: string, lang: LanguageCode = 'en', enabled = true): void {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang === 'kn' ? 'kn-IN' : 'en-IN';
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis errors in headless environments
  }
}
