/**
 * Mengarahkan pengguna ke /login bila API mengembalikan 401 Unauthorized
 * (sesi JWT habis atau akun dinonaktifkan).
 */
export function handleUnauthorizedResponse(response: Response): boolean {
  if (response.status === 401) {
    if (typeof window !== "undefined") {
      window.location.assign("/login");
    }
    return true;
  }
  return false;
}

