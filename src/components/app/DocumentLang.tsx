'use client';

import { useEffect } from 'react';
import { applyDocumentLang } from '../../lib/documentLang';
import { readPathPrefs } from '../../lib/path/storage';
import { applyPracticePrefsToDocument, loadPracticePrefs } from '../../lib/prefs';

/** Applies saved `<html lang>`, theme, text size and contrast prefs on every route. */
export function DocumentLang() {
  useEffect(() => {
    applyDocumentLang(readPathPrefs().l1);
    applyPracticePrefsToDocument(loadPracticePrefs());
  }, []);
  return null;
}
