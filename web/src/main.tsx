import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "./styles.css";
import { Shell } from "./components/Shell";
import { Library } from "./pages/Library";
import { CoursePage } from "./pages/CoursePage";
import { Reader } from "./pages/Reader";
import { Settings } from "./pages/Settings";
import { GlossaryPage } from "./pages/Glossary";
import { DriveImport } from "./pages/DriveImport";
import { StudyPage } from "./pages/Study";
import { can } from "./lib/api";
import { ErrorToast, showError } from "./components/ErrorToast";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 5_000 } },
  // Actions that handle their own errors show them in place; the rest say so in a toast.
  mutationCache: new MutationCache({ onError: (err, _vars, _ctx, mutation) => { if (!mutation.options.onError && !mutation.meta?.inlineError) showError(err); } }),
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/c/:courseId/d/:docId" element={<Reader />} />
          <Route path="/" element={<Shell><Library /></Shell>} />
          <Route path="/c/:courseId" element={<Shell><CoursePage /></Shell>} />
          <Route path="/c/:courseId/glossary" element={<Shell><GlossaryPage /></Shell>} />
          <Route path="/c/:courseId/study" element={<Shell><StudyPage /></Shell>} />
          <Route path="/settings" element={<Shell><Settings /></Shell>} />
          {can.driveImport && <Route path="/import" element={<Shell><DriveImport /></Shell>} />}
          <Route path="*" element={<Shell><Library /></Shell>} />
        </Routes>
      </BrowserRouter>
      <ErrorToast />
    </QueryClientProvider>
  </StrictMode>,
);
