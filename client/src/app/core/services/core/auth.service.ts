import { Injectable } from '@angular/core';
import { BehaviorSubject, firstValueFrom, Observable } from 'rxjs';
import { Apollo } from 'apollo-angular';
import { ME_QUERY } from '../../graphql/queries';

export interface UserProfile {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  avatarUrl?: string | null;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private user$ = new BehaviorSubject<UserProfile | null>(null);

  constructor(private apollo: Apollo) {}

  get currentUser$(): Observable<UserProfile | null> {
    return this.user$.asObservable();
  }

  async me(): Promise<UserProfile | null> {
    try {
      const resp = await firstValueFrom(
        this.apollo.query<{ me: UserProfile }>({
          query: ME_QUERY,
          fetchPolicy: 'network-only',
        }),
      );
      const profile = resp.data?.me ?? null;
      this.user$.next(profile);
      return profile;
    } catch (e) {
      this.user$.next(null);
      return null;
    }
  }

  // convenience
  get userSnapshot(): UserProfile | null {
    return this.user$.value;
  }

  get userId(): string | null {
    return this.user$.value?.id ?? null;
  }
}
