// Quiz and flashcards on the server: loads the course from disk. The logic is in shared/study/quiz.ts.
import * as study from "../../shared/study/quiz.ts";
import { getStudy } from "../store/study.ts";
import { getGlossary } from "../store/glossary.ts";
import { allExplanations } from "./collect.ts";
import type { QuizQuestion } from "../../shared/types.ts";

type Scope = { docId?: string; sectionId?: string };

export const quizQuestions = (courseId: string, scope?: Scope): QuizQuestion[] => study.quizQuestions(allExplanations(courseId), scope);

export const quizRound = (courseId: string, scope: Scope, n: number) => study.quizRound(quizQuestions(courseId, scope), getStudy(courseId).quiz, n, Math.random);

export const dueCards = (courseId: string): study.DueCards => study.dueCards(getGlossary(courseId), getStudy(courseId).cards, Date.now());
