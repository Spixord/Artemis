import { CanActivateFn } from '@angular/router';

export const authGuard: CanActivateFn = async () => {
    const response = await fetch('/api/core/graphql/', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: '{ isAuthenticated }' }),
    });
    const body = (await response.json().catch(() => null)) as { data?: { isAuthenticated?: boolean } } | null;
    if (body?.data?.isAuthenticated) {
        return true;
    }
    const returnTo = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.assign(`/login?returnTo=${returnTo}`);
    return false;
};
