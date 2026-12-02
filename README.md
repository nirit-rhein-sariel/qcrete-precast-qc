# Precast QC – בקרת איכות לייצור אלמנטים טרומיים

אפליקציית תיעוד ליקויים בייצור אלמנטים טרומיים לפני יציקה, עם הפקת דוח PDF ממותג (רמט + Qcrete) ולוח מנהלים.

- האתר עצמו נמצא בתיקייה `docs/` ומתפרסם ב-GitHub Pages.
- הנתונים והתמונות נשמרים ב-Firebase (Cloud Firestore, מסלול Spark החינמי). המכשיר מתחבר פעם אחת עם קוד חיבור.
- פרטי החיבור ל-Firebase נמצאים ב-`docs/firebase-config.js`, וכללי האבטחה ב-`firestore.rules`.
- קוד המקור ב-`src/` (React). בנייה מחדש: `npm install && npm run build`.
