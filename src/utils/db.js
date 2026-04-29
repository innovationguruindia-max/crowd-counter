import localforage from 'localforage';

const store = localforage.createInstance({
  name: 'CrowdCountDB',
  storeName: 'sessions',
});

const reportStore = localforage.createInstance({
  name: 'CrowdCountDB',
  storeName: 'reports',
});

// ─── Sessions ─────────────────────────────────────────────────────────────────

export async function saveSession(session) {
  const id = session.id || `session_${Date.now()}`;
  const record = { ...session, id };
  await store.setItem(id, record);
  return record;
}

export async function getAllSessions() {
  const sessions = [];
  await store.iterate((value) => { sessions.push(value); });
  sessions.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  return sessions;
}

export async function deleteSession(id) {
  await store.removeItem(id);
}

export async function clearAllSessions() {
  await store.clear();
}

// ─── Reports (incorrect count feedback) ───────────────────────────────────────

export async function saveReport(report) {
  const id = report.id || `report_${Date.now()}`;
  const record = { ...report, id, timestamp: new Date().toISOString() };
  await reportStore.setItem(id, record);
  return record;
}

export async function getAllReports() {
  const reports = [];
  await reportStore.iterate((value) => { reports.push(value); });
  reports.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  return reports;
}

export async function deleteReport(id) {
  await reportStore.removeItem(id);
}

export async function clearAllReports() {
  await reportStore.clear();
}

export async function exportReports() {
  const reports = await getAllReports();
  return JSON.stringify(reports, null, 2);
}
