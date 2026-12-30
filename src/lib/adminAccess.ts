export type AdminDenyReason =
  | 'no_token'
  | 'invalid_token'
  | 'document_not_found'
  | 'is_admin_missing_or_false'
  | 'firestore_permission_denied'
  | 'firestore_collection_forbidden'
  | 'email_not_verified'
  | 'server_error';

export type AdminAccessState =
  | { status: 'loading'; uid: string | null }
  | { status: 'allowed'; uid: string }
  | {
      status: 'denied';
      uid: string | null;
      reason: AdminDenyReason | string;
      message: string;
    };

export function formatAdminDenyConsoleLabel(reason: string): string {
  switch (reason) {
    case 'no_token':
    case 'invalid_token':
      return 'no token';
    case 'document_not_found':
      return 'document not found';
    case 'is_admin_missing_or_false':
      return 'is_admin missing or false';
    case 'email_not_verified':
      return 'email not verified';
    case 'firestore_permission_denied':
    case 'firestore_collection_forbidden':
    case 'server_error':
    default:
      return 'server error';
  }
}

export function formatAdminDenyConsoleMessage(
  reason: string,
  detailMessage?: string
): string {
  const label = formatAdminDenyConsoleLabel(reason);
  const suffix = detailMessage ? ` — ${detailMessage}` : '';
  return `[admin] Access denied (${label} | ${reason})${suffix}`;
}

export function resolveAdminRouteDecision(params: {
  authReady: boolean;
  hasUser: boolean;
  userUid: string | null;
  emailReady: boolean;
  adminAccess: AdminAccessState;
  hasProfile: boolean;
}): 'loading' | 'denied' | 'allowed' {
  if (!params.authReady) {
    return 'loading';
  }
  if (!params.hasUser || !params.userUid) {
    return 'denied';
  }
  if (!params.emailReady) {
    return 'denied';
  }
  if (params.adminAccess.status === 'loading' || params.adminAccess.uid !== params.userUid) {
    return 'loading';
  }
  if (params.adminAccess.status === 'denied') {
    return 'denied';
  }
  if (!params.hasProfile) {
    return 'loading';
  }
  return 'allowed';
}
