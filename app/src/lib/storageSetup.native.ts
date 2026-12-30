// Phones have no localStorage; expo-sqlite adds one that survives app restarts.
import "expo-sqlite/localStorage/install";

// Earlier versions kept the login here, unprotected. It moved to the phone's secure storage.
for (const key of Object.keys(localStorage)) if (key.startsWith("sb-")) localStorage.removeItem(key);
