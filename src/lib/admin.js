// Admin status comes only from the database (profiles.role), which users cannot edit themselves.
export function isAdminUser(_user, profileRole) {
  return profileRole === "admin";
}
