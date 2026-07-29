// ============================================
// SecureMed: Shared JavaScript Utilities
// ============================================

const API_BASE = '';

/**
 * Authenticated fetch wrapper — attaches JWT Authorization header.
 */
async function apiFetch(url, options = {}) {
    const token = localStorage.getItem('securemed_token');
    const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {})
    };
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE}${url}`, { ...options, headers });

    if (response.status === 401 || response.status === 403) {
        localStorage.clear();
        window.location.href = '/index.html';
        return null;
    }

    return response;
}

/**
 * Logout — clears token and redirects to login.
 */
function logout() {
    localStorage.removeItem('securemed_token');
    localStorage.removeItem('securemed_role');
    localStorage.removeItem('securemed_name');
    window.location.href = '/index.html';
}

/**
 * Check auth on page load — verifies token exists and role matches.
 */
function checkAuth(expectedRole) {
    const token = localStorage.getItem('securemed_token');
    const role = localStorage.getItem('securemed_role');

    if (!token) {
        window.location.href = '/index.html';
        return false;
    }

    if (expectedRole) {
        const allowed = Array.isArray(expectedRole) ? expectedRole : [expectedRole];
        if (!allowed.includes(role)) {
            window.location.href = '/index.html';
            return false;
        }
    }

    return true;
}

/**
 * Get stored user info.
 */
function getUserInfo() {
    return {
        name: localStorage.getItem('securemed_name') || 'User',
        role: localStorage.getItem('securemed_role') || 'Unknown'
    };
}

/**
 * Show an alert message in a container.
 */
function showAlert(containerId, message, type = 'error') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const icons = { error: '⚠️', success: '✅', info: 'ℹ️' };
    container.innerHTML = `<div class="alert alert-${type}">${icons[type] || ''} ${message}</div>`;

    if (type === 'success') {
        setTimeout(() => { container.innerHTML = ''; }, 4000);
    }
}

/**
 * Format date for display.
 */
function formatDate(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-US', {
        year: 'numeric', month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit'
    });
}

/**
 * Create a status badge.
 */
function statusBadge(status) {
    const map = {
        'Scheduled': 'badge-info',
        'Completed': 'badge-success',
        'Cancelled': 'badge-danger'
    };
    return `<span class="badge ${map[status] || 'badge-info'}">${status}</span>`;
}

/**
 * Redirect to the appropriate dashboard based on role.
 */
function redirectToDashboard(role) {
    const routes = {
        'Patient': '/patient.html',
        'Doctor': '/doctor.html',
        'Specialist': '/doctor.html',
        'Admin': '/admin.html'
    };
    window.location.href = routes[role] || '/index.html';
}

/**
 * Populate top bar user info.
 */
function initTopBar() {
    const user = getUserInfo();
    const nameEl = document.getElementById('user-name');
    const badgeEl = document.getElementById('role-badge');

    if (nameEl) nameEl.textContent = user.name;
    if (badgeEl) {
        badgeEl.textContent = user.role;
        badgeEl.className = `role-badge ${user.role.toLowerCase()}`;
    }
}
