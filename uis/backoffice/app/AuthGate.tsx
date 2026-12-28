"use client";

import { type Session, type SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { supabase } from "../lib/supabase";
import styles from "./AuthGate.module.css";

export default function AuthGate({ children }: { children: ReactNode }) {
  if (!supabase) {
    return (
      <main className={styles.container}>
        <p>Configura la URL y la clave pública de Supabase en .env.local para iniciar sesión.</p>
      </main>
    );
  }

  return <ConfiguredAuthGate client={supabase}>{children}</ConfiguredAuthGate>;
}

function ConfiguredAuthGate({
  client,
  children,
}: {
  client: SupabaseClient;
  children: ReactNode;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setLoadingSession(false);
    });

    return () => subscription.unsubscribe();
  }, [client]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { error: authError } = await client.auth.signInWithPassword({ email, password });
      if (authError) {
        setError(authError.message);
      } else {
        setPassword("");
      }
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "No se pudo iniciar sesión.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError(null);
    try {
      const { error: authError } = await client.auth.signOut();
      if (authError) setError(authError.message);
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "No se pudo cerrar sesión.");
    } finally {
      setBusy(false);
    }
  }

  if (loadingSession) {
    return <main className={styles.container}>Comprobando sesión...</main>;
  }

  if (!session) {
    return (
      <main className={styles.container}>
        <form className={styles.form} onSubmit={signIn}>
          <h1>Iniciar sesión</h1>
          <label htmlFor="auth-email">Correo electrónico</label>
          <input id="auth-email" type="email" autoComplete="username" value={email}
            onChange={(event) => setEmail(event.target.value)} required />
          <label htmlFor="auth-password">Contraseña</label>
          <input id="auth-password" type="password" autoComplete="current-password" value={password}
            onChange={(event) => setPassword(event.target.value)} required />
          {error && <p role="alert">{error}</p>}
          <button type="submit" disabled={busy}>{busy ? "Ingresando..." : "Ingresar"}</button>
        </form>
      </main>
    );
  }

  return (
    <>
      <div className={styles.sessionBar}>
        {error && <p role="alert">{error}</p>}
        <button type="button" onClick={signOut} disabled={busy}>Cerrar sesión</button>
      </div>
      {children}
    </>
  );
}
