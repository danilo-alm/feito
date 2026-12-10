"use client";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Mascot } from "../client/ambience";
import { onTaskReaction, playMascotSound } from "../client/ambience-events";
import { hourIn } from "../client/greeting";
import { accessoryArt, dressRig, useMascotAccessory } from "./mascot-accessory";

export type MascotMood = "idle" | "walk" | "look" | "party" | "sleep" | "poke" | "dizzy" | "held" | "fall" | "land" | "shake" | "yawn" | "bored";

// Desenho dos seis mascotes num quadro de 80 px. O Tux é o pinguim do Linux, criado por Larry Ewing; o desenho aqui é próprio.
// Cada espécie mostra só as suas partes (.mc-only-*);
// o humor e a direção vêm das classes do elemento de fora. Os desenhos são fixos e vêm deste arquivo.
const RIG = "<ellipse class=\"mc-shadow\" cx=\"40\" cy=\"76\" rx=\"19\" ry=\"3.2\" fill=\"rgba(42,41,38,.14)\"/><g class=\"mc-legL\"><rect class=\"mc-only-broto\" x=\"27\" y=\"63\" width=\"10\" height=\"12\" rx=\"5\" fill=\"#D6BD8E\" stroke=\"#9C8460\" stroke-width=\"1.6\"/><rect class=\"mc-only-novelo\" x=\"27\" y=\"63\" width=\"10\" height=\"12\" rx=\"5\" fill=\"#E39A5E\" stroke=\"#8E5A2E\" stroke-width=\"1.6\"/><rect class=\"mc-only-castanha\" x=\"28\" y=\"64\" width=\"9\" height=\"11\" rx=\"4.5\" fill=\"#A8805C\" stroke=\"#5E4230\" stroke-width=\"1.6\"/><path class=\"mc-only-pipoca\" d=\"M33 65 V73.5 M29.5 75 L33 73 L36.5 75\" fill=\"none\" stroke=\"#D9692A\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><g class=\"mc-only-picole\"><path d=\"M26.5 74.8 Q26.8 67.6 32 67.2 Q37.2 67.6 37.5 74.8 Q35.4 73.4 34 75 Q32 73.4 30 75 Q28.6 73.4 26.5 74.8Z\" fill=\"#F29B38\" stroke=\"#A8560F\" stroke-width=\"1.5\" stroke-linejoin=\"round\"/></g><g class=\"mc-only-tux\"><path d=\"M22.6 74.7 C22.6 70.2 26.4 67.6 30.6 67.6 C35 67.6 37.8 70.4 37.8 74.7 Q35.8 73.2 33.9 75 Q31.9 73.2 30 75 Q28 73.2 26.1 75 Q24.6 73.4 22.6 74.7Z\" fill=\"#F2B33D\" stroke=\"#9A6416\" stroke-width=\"1.5\" stroke-linejoin=\"round\"/></g></g><g class=\"mc-legR\"><rect class=\"mc-only-broto\" x=\"43\" y=\"63\" width=\"10\" height=\"12\" rx=\"5\" fill=\"#D6BD8E\" stroke=\"#9C8460\" stroke-width=\"1.6\"/><rect class=\"mc-only-novelo\" x=\"43\" y=\"63\" width=\"10\" height=\"12\" rx=\"5\" fill=\"#E39A5E\" stroke=\"#8E5A2E\" stroke-width=\"1.6\"/><rect class=\"mc-only-castanha\" x=\"43\" y=\"64\" width=\"9\" height=\"11\" rx=\"4.5\" fill=\"#A8805C\" stroke=\"#5E4230\" stroke-width=\"1.6\"/><path class=\"mc-only-pipoca\" d=\"M47 65 V73.5 M43.5 75 L47 73 L50.5 75\" fill=\"none\" stroke=\"#D9692A\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><g class=\"mc-only-picole\"><path d=\"M42.5 74.8 Q42.8 67.6 48 67.2 Q53.2 67.6 53.5 74.8 Q51.4 73.4 50 75 Q48 73.4 46 75 Q44.6 73.4 42.5 74.8Z\" fill=\"#F29B38\" stroke=\"#A8560F\" stroke-width=\"1.5\" stroke-linejoin=\"round\"/></g><g class=\"mc-only-tux\"><path d=\"M57.4 74.7 C57.4 70.2 53.6 67.6 49.4 67.6 C45 67.6 42.2 70.4 42.2 74.7 Q44.2 73.2 46.1 75 Q48.1 73.2 50 75 Q52 73.2 53.9 75 Q55.4 73.4 57.4 74.7Z\" fill=\"#F2B33D\" stroke=\"#9A6416\" stroke-width=\"1.5\" stroke-linejoin=\"round\"/></g></g><g class=\"mc-body\"><g class=\"mc-only-novelo\"><g class=\"mc-tail\"><path d=\"M60 64 C74 64 78 48 71 40 C69 37.5 65.5 39 66.5 42 C70 49 68 58 59 58Z\" fill=\"#F0B276\" stroke=\"#8E5A2E\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path d=\"M70 44.5 L67.2 45.8 M71 50 L68 50 M69.5 55 L66.8 54\" stroke=\"#C77B3E\" stroke-width=\"1.6\" stroke-linecap=\"round\"/></g></g><g class=\"mc-armL\"><path class=\"mc-only-broto\" d=\"M18 51 C11 52 8.5 58 12.5 61 C15.5 62.5 18.5 59 19.5 55.5\" fill=\"#E3CB9D\" stroke=\"#9C8460\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path class=\"mc-only-novelo\" d=\"M18 51 C11 52 8.5 58 12.5 61 C15.5 62.5 18.5 59 19.5 55.5\" fill=\"#F0B276\" stroke=\"#8E5A2E\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path class=\"mc-only-castanha\" d=\"M19 52 C13 53 11 58 14 60.5 C16.5 61.5 19 58.5 20 55.5\" fill=\"#E8CFA8\" stroke=\"#5E4230\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path class=\"mc-only-pipoca\" d=\"M19 44 C10 46 7 55 12.5 61 C15.5 58.5 19 54 20.5 49.5Z\" fill=\"#E8B83A\" stroke=\"#A87A10\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><g class=\"mc-only-picole\"><path d=\"M19 44.5 C11 48 7.5 57 10.5 63.5 C14.5 62 18.5 57.5 20 52Z\" fill=\"#3F4B5E\" stroke=\"#1E2531\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/></g><g class=\"mc-only-tux\"><path d=\"M19.8 42.5 C12 45 6.8 54.5 8.8 63.4 C13.6 63.4 18.3 58.6 20.8 51.6Z\" fill=\"#3B3936\" stroke=\"#2B2927\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/></g></g><g class=\"mc-armR\"><path class=\"mc-only-broto\" d=\"M62 51 C69 52 71.5 58 67.5 61 C64.5 62.5 61.5 59 60.5 55.5\" fill=\"#E3CB9D\" stroke=\"#9C8460\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path class=\"mc-only-novelo\" d=\"M62 51 C69 52 71.5 58 67.5 61 C64.5 62.5 61.5 59 60.5 55.5\" fill=\"#F0B276\" stroke=\"#8E5A2E\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path class=\"mc-only-castanha\" d=\"M61 52 C67 53 69 58 66 60.5 C63.5 61.5 61 58.5 60 55.5\" fill=\"#E8CFA8\" stroke=\"#5E4230\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path class=\"mc-only-pipoca\" d=\"M61 44 C70 46 73 55 67.5 61 C64.5 58.5 61 54 59.5 49.5Z\" fill=\"#E8B83A\" stroke=\"#A87A10\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><g class=\"mc-only-picole\"><path d=\"M61 44.5 C69 48 72.5 57 69.5 63.5 C65.5 62 61.5 57.5 60 52Z\" fill=\"#3F4B5E\" stroke=\"#1E2531\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/></g><g class=\"mc-only-tux\"><path d=\"M60.2 42.5 C68 45 73.2 54.5 71.2 63.4 C66.4 63.4 61.7 58.6 59.2 51.6Z\" fill=\"#3B3936\" stroke=\"#2B2927\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/></g></g><g class=\"mc-only-broto\"><path d=\"M14 50 C14 31 26 21 40 21 C54 21 66 31 66 50 C66 64 56 71 40 71 C24 71 14 64 14 50Z\" fill=\"#EBD8B0\"/><path d=\"M57 31 C64 39 66 55 59 63 C53 69 45 71 36 70.6 C51 66 60 54 57 31Z\" fill=\"#DCC395\"/><ellipse cx=\"29\" cy=\"32.5\" rx=\"7\" ry=\"3.6\" transform=\"rotate(-28 29 32.5)\" fill=\"#F8EDD5\"/><ellipse cx=\"40\" cy=\"58\" rx=\"13\" ry=\"9\" fill=\"#F3E4C3\" opacity=\".8\"/><path d=\"M14 50 C14 31 26 21 40 21 C54 21 66 31 66 50 C66 64 56 71 40 71 C24 71 14 64 14 50Z\" fill=\"none\" stroke=\"#9C8460\" stroke-width=\"1.8\"/><g class=\"mc-sprout\"><path d=\"M40 22 C40 17 41 14 42.5 10.5\" fill=\"none\" stroke=\"#2F6B4A\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><path d=\"M41 13 C34 5 25.5 7 25 12.5 C31 16.5 37 15.5 41 13Z\" fill=\"#62AB7B\" stroke=\"#2F6B4A\" stroke-width=\"1.4\" stroke-linejoin=\"round\"/><path d=\"M40 13 C36 11.5 32 11 28.5 11.5\" fill=\"none\" stroke=\"#2F6B4A\" stroke-width=\".9\" stroke-linecap=\"round\" opacity=\".55\"/><path d=\"M42.5 11 C47 2 56 2.5 57.5 8 C52.5 13 46.5 13.5 42.5 11Z\" fill=\"#3F8A61\" stroke=\"#2F6B4A\" stroke-width=\"1.4\" stroke-linejoin=\"round\"/><path d=\"M43.5 10.5 C47 8.5 51 7.5 54.5 7.5\" fill=\"none\" stroke=\"#2F6B4A\" stroke-width=\".9\" stroke-linecap=\"round\" opacity=\".55\"/></g></g><g class=\"mc-only-novelo\"><g class=\"mc-ears\"><path d=\"M19.5 35 L17.5 14 L33 23.5Z\" fill=\"#F0B276\" stroke=\"#8E5A2E\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path d=\"M21.5 29 L20.5 19 L28.5 24Z\" fill=\"#F2A69E\"/><path d=\"M60.5 35 L62.5 14 L47 23.5Z\" fill=\"#F0B276\" stroke=\"#8E5A2E\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path d=\"M58.5 29 L59.5 19 L51.5 24Z\" fill=\"#F2A69E\"/></g><path d=\"M14 50 C14 31 26 22 40 22 C54 22 66 31 66 50 C66 64 56 71 40 71 C24 71 14 64 14 50Z\" fill=\"#F0B276\"/><path d=\"M57 32 C64 40 66 55 59 63 C53 69 45 71 36 70.6 C51 66 60 54 57 32Z\" fill=\"#DB955A\"/><ellipse cx=\"29\" cy=\"33\" rx=\"6.5\" ry=\"3.4\" transform=\"rotate(-28 29 33)\" fill=\"#F9D3A6\"/><ellipse cx=\"40\" cy=\"59\" rx=\"12.5\" ry=\"9\" fill=\"#FBE8CF\"/><path d=\"M34.5 25.5 L36 30.5 M40 24 V30 M45.5 25.5 L44 30.5 M15.5 47 L20 48 M15 53 L19.5 52.5 M64.5 47 L60 48 M65 53 L60.5 52.5\" stroke=\"#C77B3E\" stroke-width=\"1.8\" stroke-linecap=\"round\"/><path d=\"M14 50 C14 31 26 22 40 22 C54 22 66 31 66 50 C66 64 56 71 40 71 C24 71 14 64 14 50Z\" fill=\"none\" stroke=\"#8E5A2E\" stroke-width=\"1.8\"/></g><g class=\"mc-only-castanha\"><path d=\"M12 52 L6.5 46.5 L11.5 42 L6 35.5 L13.5 33 L10.5 25 L18.5 25 L18.5 17 L26.5 20 L29.5 12 L35.5 18 L41 10 L45.5 18 L51.5 12.5 L53.5 21 L61.5 18.5 L59.5 27 L67.5 28 L63.5 35 L70.5 39 L64.5 44 L69.5 50 L63.5 54 C61 65 52 71 40 71 C28 71 18 66 12 52Z\" fill=\"#8E6A4C\" stroke=\"#5E4230\" stroke-width=\"1.8\" stroke-linejoin=\"round\"/><path d=\"M16 30 L21 33 M24 22 L27 27 M37 17 L38 23 M48 18 L46.5 24 M58 24 L54.5 28 M64 34 L59 36\" stroke=\"#B08A66\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><circle cx=\"23.5\" cy=\"35\" r=\"4.2\" fill=\"#C9A27E\" stroke=\"#5E4230\" stroke-width=\"1.5\"/><circle cx=\"56.5\" cy=\"35\" r=\"4.2\" fill=\"#C9A27E\" stroke=\"#5E4230\" stroke-width=\"1.5\"/><path d=\"M19.5 52 C19.5 39 29 33 40 33 C51 33 60.5 39 60.5 52 C60.5 63 51.5 70 40 70 C28.5 70 19.5 63 19.5 52Z\" fill=\"#F2DEC0\" stroke=\"#5E4230\" stroke-width=\"1.5\"/><path d=\"M54 40 C59 46 60 56 55 63 C51 67 46 69.5 40 70 C50 64 56 54 54 40Z\" fill=\"#E4C9A3\"/><ellipse cx=\"31\" cy=\"38.5\" rx=\"5\" ry=\"2.4\" transform=\"rotate(-20 31 38.5)\" fill=\"#FBEEDB\"/><g class=\"mc-sprout\"><path d=\"M44 17 C41.5 10 46.5 5 52.5 5.5 C53 11 49.5 16 44 17Z\" fill=\"#E0873A\" stroke=\"#9A4F1E\" stroke-width=\"1.3\" stroke-linejoin=\"round\"/><path d=\"M44.5 16.5 L50.5 8\" stroke=\"#9A4F1E\" stroke-width=\".9\" stroke-linecap=\"round\"/></g></g><g class=\"mc-only-pipoca\"><g class=\"mc-sprout\"><path d=\"M38.5 23 C35.5 16 37.5 11 41 9.5 C40.5 14 41.5 18.5 43 22.5Z\" fill=\"#F4CC52\" stroke=\"#A87A10\" stroke-width=\"1.4\" stroke-linejoin=\"round\"/><path d=\"M41.5 22.5 C42.5 14.5 47.5 11 51 12 C48 15 46 19 45 23Z\" fill=\"#E8B83A\" stroke=\"#A87A10\" stroke-width=\"1.4\" stroke-linejoin=\"round\"/></g><path d=\"M15 50 C15 32 26 22 40 22 C54 22 65 32 65 50 C65 64 55 71 40 71 C25 71 15 64 15 50Z\" fill=\"#F4CC52\"/><path d=\"M56 32 C63 40 65 55 58 63 C52 69 45 71 36 70.6 C50 66 59 54 56 32Z\" fill=\"#E0AE2C\"/><ellipse cx=\"29\" cy=\"33\" rx=\"6.5\" ry=\"3.4\" transform=\"rotate(-28 29 33)\" fill=\"#FBE59A\"/><ellipse cx=\"40\" cy=\"59\" rx=\"13\" ry=\"9.5\" fill=\"#FBEBB5\"/><path d=\"M33 58 Q35 60.5 37 58 M38 61.5 Q40 64 42 61.5 M43 58 Q45 60.5 47 58\" fill=\"none\" stroke=\"#E0AE2C\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><path d=\"M15 50 C15 32 26 22 40 22 C54 22 65 32 65 50 C65 64 55 71 40 71 C25 71 15 64 15 50Z\" fill=\"none\" stroke=\"#A87A10\" stroke-width=\"1.8\"/></g><g class=\"mc-only-picole\"><path d=\"M14 50 C14 31 26 21 40 21 C54 21 66 31 66 50 C66 64 56 71 40 71 C24 71 14 64 14 50Z\" fill=\"#3F4B5E\"/><path d=\"M57 31 C64 39 66 55 59 63 C53 69 45 71 36 70.6 C51 66 60 54 57 31Z\" fill=\"#303A4A\"/><ellipse cx=\"25.5\" cy=\"31\" rx=\"5.5\" ry=\"2.8\" transform=\"rotate(-34 25.5 31)\" fill=\"#64738C\"/><path d=\"M40 33.2 C36 29.6 24.2 30 23 40 C22.3 46 24 50 25.8 53 C24 60.5 29 69.6 40 69.6 C51 69.6 56 60.5 54.2 53 C56 50 57.7 46 57 40 C55.8 30 44 29.6 40 33.2Z\" fill=\"#FBF3E2\"/><path d=\"M52 41 C54.5 47 54 52 52.5 54 C54.5 61 50 68.5 41 69.5 C49 64 51.5 58 50 53 C52 50 53 46 52 41Z\" fill=\"#EEDFC0\"/><path d=\"M14 50 C14 31 26 21 40 21 C54 21 66 31 66 50 C66 64 56 71 40 71 C24 71 14 64 14 50Z\" fill=\"none\" stroke=\"#1E2531\" stroke-width=\"1.8\"/><g class=\"mc-sprout\"><path d=\"M39 22.5 C36.5 17 38 12.5 41.5 11 C41 14.5 42 18 44 21.8Z\" fill=\"#3F4B5E\" stroke=\"#1E2531\" stroke-width=\"1.4\" stroke-linejoin=\"round\"/><path d=\"M42.6 21.9 C43.6 17.2 46.6 15 49.2 15.4 C47.2 17.4 46.2 19.6 45.8 22.4Z\" fill=\"#3F4B5E\" stroke=\"#1E2531\" stroke-width=\"1.4\" stroke-linejoin=\"round\"/></g><g class=\"pg-scarf\"><path d=\"M57 60.5 C58.6 64.5 59 68.5 58.5 72.2 L63.6 71.4 C64 67.4 63 63 61.4 59.2Z\" fill=\"#3E9A6E\" stroke=\"#1F5E43\" stroke-width=\"1.4\" stroke-linejoin=\"round\"/><path d=\"M58.8 66 L62.9 65.3 M58.9 69 L63.3 68.4\" stroke=\"#CFEBDA\" stroke-width=\"1.3\" stroke-linecap=\"round\"/><path d=\"M59.4 72.1 L59.2 74.4 M61.1 71.9 L61.1 74.2 M62.8 71.6 L63 73.9\" stroke=\"#1F5E43\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><path d=\"M16.4 55 C27 60.6 53 60.6 63.6 55 L63 60.6 C52 66.6 28 66.6 17 60.6Z\" fill=\"#3E9A6E\" stroke=\"#1F5E43\" stroke-width=\"1.5\" stroke-linejoin=\"round\"/><path d=\"M24 59.6 L23.6 62.6 M31 61.3 L30.8 64.3 M38 62 V65 M45 61.9 L45.2 64.9 M52 61.2 L52.4 64.2 M58.6 59.4 L59.2 62.2\" stroke=\"#CFEBDA\" stroke-width=\"1.2\" stroke-linecap=\"round\" opacity=\".85\"/></g></g><g class=\"mc-only-tux\"><path d=\"M40 17 C52 17 59 25 59.5 36 C59.8 41 62.4 45 64.8 50 C68.2 58 64.5 71 40 71 C15.5 71 11.8 58 15.2 50 C17.6 45 20.2 41 20.5 36 C21 25 28 17 40 17Z\" fill=\"#3B3936\"/><path d=\"M53.6 23.4 C58.2 29.6 58 36.6 60 41.8 C63.2 47.4 67.4 56.4 62 63.2 C57 69.2 48 71 38 70.8 C53.4 66 61.4 56.2 56 45 C52.8 38 57.2 31 53.6 23.4Z\" fill=\"#2C2A28\"/><ellipse cx=\"28.6\" cy=\"26.4\" rx=\"5.2\" ry=\"2.5\" transform=\"rotate(-36 28.6 26.4)\" fill=\"#6B6660\"/><path d=\"M40 46.4 C46 45 55.2 45.4 57.9 51 C60.6 57 58 66 52 68.6 C48 70 44 70.2 40 70.2 C36 70.2 32 70 28 68.6 C22 66 19.4 57 22.1 51 C24.8 45.4 34 45 40 46.4Z\" fill=\"#F6EEDD\"/><path d=\"M53.2 49.8 C57.4 55 58.8 63.4 52 68.6 C48 70 44.6 70.2 41.2 70.2 C49.4 66 53.8 59 53.2 49.8Z\" fill=\"#E6D6B8\"/><path d=\"M40 17 C52 17 59 25 59.5 36 C59.8 41 62.4 45 64.8 50 C68.2 58 64.5 71 40 71 C15.5 71 11.8 58 15.2 50 C17.6 45 20.2 41 20.5 36 C21 25 28 17 40 17Z\" fill=\"none\" stroke=\"#2B2927\" stroke-width=\"1.8\"/></g><g class=\"mc-face\"><ellipse class=\"mc-cheek\" cx=\"27\" cy=\"49.5\" rx=\"4.4\" ry=\"2.8\" fill=\"#F29A8E\" opacity=\".55\"/><ellipse class=\"mc-cheek\" cx=\"53\" cy=\"49.5\" rx=\"4.4\" ry=\"2.8\" fill=\"#F29A8E\" opacity=\".55\"/><g class=\"mc-eyes\"><g class=\"mc-e-open\"><g class=\"mc-blink\"><ellipse cx=\"32\" cy=\"42\" rx=\"3.3\" ry=\"3.9\" fill=\"#2A2926\"/><circle cx=\"33.3\" cy=\"40.5\" r=\"1.25\" fill=\"#FFFFFF\"/><circle cx=\"31.2\" cy=\"43.8\" r=\".6\" fill=\"#FFFFFF\"/></g><g class=\"mc-blink\"><ellipse cx=\"48\" cy=\"42\" rx=\"3.3\" ry=\"3.9\" fill=\"#2A2926\"/><circle cx=\"49.3\" cy=\"40.5\" r=\"1.25\" fill=\"#FFFFFF\"/><circle cx=\"47.2\" cy=\"43.8\" r=\".6\" fill=\"#FFFFFF\"/></g></g><g class=\"mc-e-happy\" fill=\"none\" stroke=\"#2A2926\" stroke-width=\"2.3\" stroke-linecap=\"round\"><path d=\"M28.5 43.5 Q32 38.5 35.5 43.5\"/><path d=\"M44.5 43.5 Q48 38.5 51.5 43.5\"/></g><g class=\"mc-e-closed\" fill=\"none\" stroke=\"#2A2926\" stroke-width=\"2\" stroke-linecap=\"round\"><path d=\"M28.5 43 Q32 46 35.5 43\"/><path d=\"M44.5 43 Q48 46 51.5 43\"/></g><g class=\"mc-e-dizzy\" fill=\"none\" stroke=\"#2A2926\" stroke-width=\"1.7\" stroke-linecap=\"round\"><path d=\"M32 42 m-3.6 0 a3.6 3.6 0 1 1 3.6 3.6 a2.5 2.5 0 1 1 2.5 -2.5 a1.3 1.3 0 1 1 -1.3 -1.3\"/><path d=\"M48 42 m-3.6 0 a3.6 3.6 0 1 1 3.6 3.6 a2.5 2.5 0 1 1 2.5 -2.5 a1.3 1.3 0 1 1 -1.3 -1.3\"/></g><g class=\"mc-only-tux\"><ellipse cx=\"31.6\" cy=\"41.3\" rx=\"5.5\" ry=\"6.7\" fill=\"#F6EEDD\"/><ellipse cx=\"48.4\" cy=\"41.3\" rx=\"5.5\" ry=\"6.7\" fill=\"#F6EEDD\"/><g class=\"mc-e-open\"><g class=\"mc-gaze\"><g class=\"mc-blink\"><ellipse cx=\"32.2\" cy=\"42\" rx=\"2.2\" ry=\"2.9\" fill=\"#24221F\"/><circle cx=\"32.9\" cy=\"40.9\" r=\".6\" fill=\"#FFFFFF\"/></g><g class=\"mc-blink\"><ellipse cx=\"47.8\" cy=\"42\" rx=\"2.2\" ry=\"2.9\" fill=\"#24221F\"/><circle cx=\"48.5\" cy=\"40.9\" r=\".6\" fill=\"#FFFFFF\"/></g></g></g><g class=\"mc-e-happy\" fill=\"none\" stroke=\"#24221F\" stroke-width=\"1.7\" stroke-linecap=\"round\"><path d=\"M28.6 43 Q31.6 40 34.6 43\"/><path d=\"M45.4 43 Q48.4 40 51.4 43\"/></g><g class=\"mc-e-closed\" fill=\"none\" stroke=\"#24221F\" stroke-width=\"1.6\" stroke-linecap=\"round\"><path d=\"M28.6 42.4 Q31.6 43.8 34.6 42.4\"/><path d=\"M45.4 42.4 Q48.4 43.8 51.4 42.4\"/></g><g class=\"mc-e-dizzy\" fill=\"none\" stroke=\"#24221F\" stroke-width=\"1.4\" stroke-linecap=\"round\"><path d=\"M29.4 40.4 L33.8 44.8 M33.8 40.4 L29.4 44.8\"/><path d=\"M46.2 40.4 L50.6 44.8 M50.6 40.4 L46.2 44.8\"/></g></g></g><g class=\"mc-only-broto\"><path class=\"mc-mo-smile\" d=\"M37 48.5 Q40 51.8 43 48.5\" fill=\"none\" stroke=\"#2A2926\" stroke-width=\"1.8\" stroke-linecap=\"round\"/><ellipse class=\"mc-mo-o\" cx=\"40\" cy=\"50\" rx=\"2\" ry=\"2.5\" fill=\"#6B2F2A\"/><g class=\"mc-mo-open\"><ellipse cx=\"40\" cy=\"50.8\" rx=\"2.8\" ry=\"2.2\" fill=\"#8C3B33\"/><ellipse cx=\"40\" cy=\"52.2\" rx=\"1.6\" ry=\".9\" fill=\"#E58376\"/><path class=\"mc-beak-low\" class=\"mc-beak-low\" class=\"mc-beak-low\" d=\"M35.5 47.5 Q40 56.5 44.5 47.5Z\" fill=\"#8C3B33\" stroke=\"#2A2926\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><ellipse cx=\"40\" cy=\"52.3\" rx=\"2.2\" ry=\"1.3\" fill=\"#E58376\"/></g><path class=\"mc-mo-sleep\" d=\"M38.3 50 Q40 51.2 41.7 50\" fill=\"none\" stroke=\"#2A2926\" stroke-width=\"1.5\" stroke-linecap=\"round\"/></g><g class=\"mc-only-novelo\"><path d=\"M22 47.5 L13 45.5 M22 50.5 L13.5 51.5 M58 47.5 L67 45.5 M58 50.5 L66.5 51.5\" stroke=\"#8E5A2E\" stroke-width=\".9\" stroke-linecap=\"round\" opacity=\".6\"/><path d=\"M38 46.4 L42 46.4 L40 48.6Z\" fill=\"#E07A80\" stroke=\"#8E5A2E\" stroke-width=\".8\" stroke-linejoin=\"round\"/><path class=\"mc-mo-smile\" d=\"M40 48.6 Q38.5 51.2 36.5 49.8 M40 48.6 Q41.5 51.2 43.5 49.8\" fill=\"none\" stroke=\"#2A2926\" stroke-width=\"1.5\" stroke-linecap=\"round\"/><ellipse class=\"mc-mo-o\" cx=\"40\" cy=\"51.2\" rx=\"1.8\" ry=\"2.1\" fill=\"#6B2F2A\"/><g class=\"mc-mo-open\"><path d=\"M36 49.4 Q40 57 44 49.4 Q40 50.6 36 49.4Z\" fill=\"#8C3B33\" stroke=\"#2A2926\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><ellipse cx=\"40\" cy=\"53.4\" rx=\"2\" ry=\"1.2\" fill=\"#E58376\"/></g><path class=\"mc-mo-sleep\" d=\"M40 48.6 Q39 50.2 37.8 49.6 M40 48.6 Q41 50.2 42.2 49.6\" fill=\"none\" stroke=\"#2A2926\" stroke-width=\"1.3\" stroke-linecap=\"round\"/></g><g class=\"mc-only-castanha\"><ellipse cx=\"40\" cy=\"47.6\" rx=\"2.7\" ry=\"2\" fill=\"#3A2A22\"/><circle cx=\"39.2\" cy=\"47\" r=\".7\" fill=\"#FFFFFF\" opacity=\".7\"/><path class=\"mc-mo-smile\" d=\"M37.5 51 Q40 53.6 42.5 51\" fill=\"none\" stroke=\"#2A2926\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><ellipse class=\"mc-mo-o\" cx=\"40\" cy=\"52.6\" rx=\"1.7\" ry=\"2\" fill=\"#6B2F2A\"/><g class=\"mc-mo-open\"><path d=\"M36.5 50.6 Q40 58 43.5 50.6Z\" fill=\"#8C3B33\" stroke=\"#2A2926\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><ellipse cx=\"40\" cy=\"54.6\" rx=\"1.9\" ry=\"1.1\" fill=\"#E58376\"/></g><path class=\"mc-mo-sleep\" d=\"M38.6 52 Q40 53 41.4 52\" fill=\"none\" stroke=\"#2A2926\" stroke-width=\"1.4\" stroke-linecap=\"round\"/></g><g class=\"mc-only-pipoca\"><path class=\"mc-mo-smile\" d=\"M36.5 46.8 L43.5 46.8 L40 51.6Z\" fill=\"#F08A2C\" stroke=\"#A8520E\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><g class=\"mc-mo-o\"><path d=\"M36.5 46.4 L43.5 46.4 L40 49.4Z\" fill=\"#F08A2C\" stroke=\"#A8520E\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M37.6 50.4 L42.4 50.4 L40 53Z\" fill=\"#E07A20\" stroke=\"#A8520E\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/></g><g class=\"mc-mo-open\"><path d=\"M36.5 51 L43.5 51 L40 56Z\" fill=\"#E07A20\" stroke=\"#A8520E\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M39 48.2 L41 48.2 Q42.6 49.6 42.4 51 Q40 52.6 37.6 51 Q37.4 49.6 39 48.2Z\" fill=\"#8C3B33\"/><ellipse cx=\"40\" cy=\"51.2\" rx=\"1.5\" ry=\".8\" fill=\"#E58376\"/><path d=\"M36 45.8 L44 45.8 L40 49Z\" fill=\"#F08A2C\" stroke=\"#A8520E\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/></g><path class=\"mc-mo-sleep\" d=\"M36.5 46.8 L43.5 46.8 L40 51.6Z\" fill=\"#F08A2C\" stroke=\"#A8520E\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/></g><g class=\"mc-only-picole\"><path class=\"mc-mo-smile\" d=\"M36.6 46.8 Q40 45.6 43.4 46.8 Q41.6 50.8 40 51 Q38.4 50.8 36.6 46.8Z\" fill=\"#F29B38\" stroke=\"#A8560F\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><g class=\"mc-mo-o\"><path d=\"M36.6 46.2 Q40 45 43.4 46.2 Q41.5 48.8 40 49 Q38.5 48.8 36.6 46.2Z\" fill=\"#F29B38\" stroke=\"#A8560F\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M37.8 50.4 Q40 49.8 42.2 50.4 Q41 52.8 40 53 Q39 52.8 37.8 50.4Z\" fill=\"#E07F22\" stroke=\"#A8560F\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/></g><g class=\"mc-mo-open\"><path d=\"M36.8 51 Q40 50.2 43.2 51 Q41.5 55.6 40 55.8 Q38.5 55.6 36.8 51Z\" fill=\"#E07F22\" stroke=\"#A8560F\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M37.4 48.2 Q40 47.6 42.6 48.2 L42.3 51.6 Q40 52.4 37.7 51.6Z\" fill=\"#8C3B33\"/><ellipse cx=\"40\" cy=\"50.8\" rx=\"1.7\" ry=\".95\" fill=\"#E58376\"/><path d=\"M36.2 45.6 Q40 44.4 43.8 45.6 Q41.8 49 40 49.2 Q38.2 49 36.2 45.6Z\" fill=\"#F29B38\" stroke=\"#A8560F\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/></g><path class=\"mc-mo-sleep\" d=\"M36.6 46.8 Q40 45.6 43.4 46.8 Q41.6 50.8 40 51 Q38.4 50.8 36.6 46.8Z\" fill=\"#F29B38\" stroke=\"#A8560F\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/></g><g class=\"mc-only-tux\"><g class=\"mc-mo-smile\"><path d=\"M36.4 48.6 Q40 47.8 43.6 48.6 Q42 52 40 52.2 Q38 52 36.4 48.6Z\" fill=\"#E39A2C\" stroke=\"#9A6416\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M34.8 46.4 Q40 44.4 45.2 46.4 Q43.4 49.2 40 49.6 Q36.6 49.2 34.8 46.4Z\" fill=\"#F5BE45\" stroke=\"#9A6416\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/></g><g class=\"mc-mo-o\"><path d=\"M36.4 50.4 Q40 49.6 43.6 50.4 Q42 53.8 40 54 Q38 53.8 36.4 50.4Z\" fill=\"#E39A2C\" stroke=\"#9A6416\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><ellipse cx=\"40\" cy=\"49.3\" rx=\"2.4\" ry=\"1.3\" fill=\"#8C3B33\"/><path d=\"M34.8 45.8 Q40 43.8 45.2 45.8 Q43.4 48.6 40 49 Q36.6 48.6 34.8 45.8Z\" fill=\"#F5BE45\" stroke=\"#9A6416\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/></g><g class=\"mc-mo-open\"><path d=\"M36.4 51.6 Q40 50.8 43.6 51.6 Q42 55 40 55.2 Q38 55 36.4 51.6Z\" fill=\"#E39A2C\" stroke=\"#9A6416\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M37 47.6 Q40 47 43 47.6 L42.6 52 Q40 52.8 37.4 52Z\" fill=\"#8C3B33\"/><ellipse cx=\"40\" cy=\"51\" rx=\"1.8\" ry=\"1\" fill=\"#E58376\"/><path d=\"M34.6 45.4 Q40 43.4 45.4 45.4 Q43.4 48.2 40 48.6 Q36.6 48.2 34.6 45.4Z\" fill=\"#F5BE45\" stroke=\"#9A6416\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/></g><g class=\"mc-mo-sleep\"><path d=\"M36.4 48.6 Q40 47.8 43.6 48.6 Q42 52 40 52.2 Q38 52 36.4 48.6Z\" fill=\"#E39A2C\" stroke=\"#9A6416\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/><path d=\"M34.8 46.4 Q40 44.4 45.2 46.4 Q43.4 49.2 40 49.6 Q36.6 49.2 34.8 46.4Z\" fill=\"#F5BE45\" stroke=\"#9A6416\" stroke-width=\"1.2\" stroke-linejoin=\"round\"/></g></g></g></g>";
const MOOD_EFFECTS = "<g class=\"mc-hearts\"><path d=\"M62 14 C58.5 10.5 59.5 6.5 62.5 7 C63.6 7.2 64.3 8.2 64.5 8.8 C64.8 8.2 65.6 7.2 66.7 7.1 C69.6 6.8 70.3 10.8 66.6 14.2 L64.6 16Z\" fill=\"#F07C9B\" stroke=\"#B5455F\" stroke-width=\"1.1\" stroke-linejoin=\"round\"/><path d=\"M12 20 C9.6 17.6 10.3 14.9 12.3 15.2 C13 15.3 13.5 16 13.6 16.4 C13.8 16 14.3 15.3 15.1 15.2 C17.1 15 17.6 17.7 15.1 20 L13.7 21.2Z\" fill=\"#F07C9B\" stroke=\"#B5455F\" stroke-width=\"1\" stroke-linejoin=\"round\" style=\"animation-delay: .12s\"/></g><g class=\"mc-stars\"><g class=\"mc-orbit\"><path d=\"M40 2 l1.2 2.6 2.6 1.2 -2.6 1.2 -1.2 2.6 -1.2 -2.6 -2.6 -1.2 2.6 -1.2Z\" fill=\"#E8B33E\"/><path d=\"M24 9 l1 2.1 2.1 1 -2.1 1 -1 2.1 -1 -2.1 -2.1 -1 2.1 -1Z\" fill=\"#E8B33E\"/><path d=\"M56 9 l1 2.1 2.1 1 -2.1 1 -1 2.1 -1 -2.1 -2.1 -1 2.1 -1Z\" fill=\"#E8B33E\"/></g></g><path class=\"mc-sweat\" d=\"M64 26 C62 29.5 61.5 31.5 63.2 32.6 C64.9 33.7 66.6 31.9 66 29.9 C65.6 28.6 64.8 27.4 64 26Z\" fill=\"#9CCBF0\" stroke=\"#4E86B5\" stroke-width=\"1\"/><g class=\"mc-confetti\"><path d=\"M10 16 l1.8 4 4 1.8 -4 1.8 -1.8 4 -1.8 -4 -4 -1.8 4 -1.8Z\" fill=\"#E8B33E\"/><path d=\"M68 9 l1.4 3 3 1.4 -3 1.4 -1.4 3 -1.4 -3 -3 -1.4 3 -1.4Z\" fill=\"#E8B33E\" style=\"animation-delay: .08s\"/><circle cx=\"20\" cy=\"6\" r=\"2\" fill=\"#F08DB6\" style=\"animation-delay: .12s\"/><circle cx=\"73\" cy=\"28\" r=\"1.8\" fill=\"#74AAFF\" style=\"animation-delay: .05s\"/><rect x=\"5\" y=\"31\" width=\"4\" height=\"2.4\" rx=\"1\" fill=\"#6CCB98\" transform=\"rotate(-30 7 32)\" style=\"animation-delay: .16s\"/><rect x=\"56\" y=\"0\" width=\"4\" height=\"2.4\" rx=\"1\" fill=\"#F59A4E\" transform=\"rotate(25 58 1)\" style=\"animation-delay: .1s\"/></g><g class=\"mc-zzz\" fill=\"#67625A\" font-family=\"Inter, sans-serif\" font-weight=\"700\"><text class=\"mc-z1\" x=\"61\" y=\"22\" font-size=\"9\">z</text><text class=\"mc-z2\" x=\"67\" y=\"13\" font-size=\"11\">z</text><text class=\"mc-z3\" x=\"73\" y=\"4\" font-size=\"13\">z</text></g>";

/** O mascote parado num humor, sem andar: serve ao passeio e aos cartões dos Ajustes e do Perfil. */
export function MascotFigure({ species, mood = "idle", facing = "right", size = 64 }: {
  species: Mascot; mood?: MascotMood; facing?: "left" | "right"; size?: number;
}) {
  const accessory = useMascotAccessory();
  return (
    <span className={`mascot mc-${species} mc-${mood}${facing === "left" ? " mc-left" : ""}`} style={{ width: size, height: size }}>
      <svg className="mascot-svg" viewBox="0 0 80 80" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: dressRig(RIG, accessory ? accessoryArt(accessory, species) : "") + MOOD_EFFECTS }} />
    </span>
  );
}

const SIZE = 64;
const TICK = 100;
const between = (min: number, max: number) => min + Math.random() * (max - min);
const ticks = (min: number, max: number) => Math.round(between(min, max) * 1000 / TICK);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// Brincadeira: o arrasto começa depois de 6 px; quatro toques em 1,4 s deixam o mascote tonto.
const DRAG_START = 6;
const DIZZY_TAPS = 4;
const DIZZY_WINDOW = 1400;
const GRAVITY = 2600;
const MAX_THROW = 700;
const MAX_TOSS = 1800;
// A velocidade do arremesso vem do arrasto nos últimos 100 ms antes de soltar; parado mais que isso, ele só cai.
const THROW_WINDOW = 100;
const MAX_TILT = 28;
// Antes de dormir, boceja. Depois de 8 min sem ponteiro nem tecla no app, fica entediado, no máximo a cada 10 min.
const YAWN_MS = 1600;
const BORED_AFTER = 8 * 60_000;
const BORED_EVERY = 10 * 60_000;
const BORED_MS = 3200;
// Parado, vira para o cursor do mouse quando ele passa a menos de 180 px.
const WATCH_RADIUS = 180;

type Facing = "left" | "right";
/** `y` é a altura acima da borda de baixo. `play` segura um humor até `until` e depois passa para `next`. */
type Walk = {
  x: number; y: number; vx: number; vy: number; tilt: number;
  target: number; speed: number; mood: MascotMood; facing: Facing; wait: number;
  until: number; next?: { mood: MascotMood; ms: number };
};
type TrailPoint = { at: number; x: number; y: number };
type Grab = { id: number; startX: number; startY: number; offsetX: number; offsetY: number; dragging: boolean; trail: TrailPoint[] };

/** Velocidade do arrasto logo antes de soltar, em px/s, com `y` positivo para cima. */
export function throwSpeed(trail: TrailPoint[], now: number) {
  const recent = trail.filter((point) => now - point.at <= THROW_WINDOW);
  const first = recent[0];
  const last = recent[recent.length - 1];
  if (!first || !last || last.at - first.at < 8) return { vx: 0, vy: 0 };
  const seconds = (last.at - first.at) / 1000;
  return { vx: (last.x - first.x) / seconds, vy: (last.y - first.y) / seconds };
}

/**
 * Passeio pela borda de baixo da área principal: anda só para os lados, para quieto, olha para o meio da tela
 * quando presta atenção e cochila de vez em quando. Com movimento reduzido, fica parado no canto.
 * Boceja antes de dormir, fica entediado depois de muito tempo sem uso e, parado, vira para o cursor que chega perto.
 * Um toque cutuca; arrastado, ele balança pendurado e, solto, segue o impulso do arremesso e cai de volta na borda de baixo.
 */
export function MascotWalk({ species, reacts, sleeps, timezone }: { species: Mascot; reacts: boolean; sleeps: boolean; timezone: string }) {
  const area = useRef<HTMLDivElement>(null);
  const pos = useRef<HTMLDivElement>(null);
  const walk = useRef<Walk>({ x: 24, y: 0, vx: 0, vy: 0, tilt: 0, target: 24, speed: 0, mood: "idle", facing: "right", wait: ticks(2, 5), until: 0 });
  const [shown, setShown] = useState<{ mood: MascotMood; facing: Facing }>(() => ({ mood: walk.current.mood, facing: walk.current.facing }));
  const grab = useRef<Grab | null>(null);
  const taps = useRef<number[]>([]);
  const controls = useRef<{ publish: () => void; startPhysics: () => void; reduced: () => boolean } | null>(null);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const width = () => Math.max(0, (area.current?.clientWidth ?? 0) - SIZE);
    const height = () => Math.max(0, (area.current?.getBoundingClientRect().bottom ?? 0) - SIZE);
    const faceCenter = (state: Walk) => { state.facing = state.x < width() / 2 ? "right" : "left"; };
    const night = () => {
      if (!sleeps) return false;
      const hour = hourIn(timezone);
      return hour >= 22 || hour < 6;
    };
    const publish = () => {
      const { x, y, tilt, mood, facing } = walk.current;
      const style = pos.current?.style;
      style?.setProperty("--mascot-x", `${x}px`);
      style?.setProperty("--mascot-y", `${y}px`);
      style?.setProperty("--mascot-tilt", `${tilt}deg`);
      const free = mood === "held" || mood === "fall";
      area.current?.classList.toggle("is-free", free);
      area.current?.classList.toggle("is-held", mood === "held");
      setShown((current) => current.mood === mood && current.facing === facing ? current : { mood, facing });
    };

    // Queda livre até a borda de baixo, com o arremesso quicando nas paredes e no alto da área.
    let frame = 0;
    let last = 0;
    let previousX = walk.current.x;
    const physics = (now: number) => {
      frame = 0;
      const state = walk.current;
      if (state.mood !== "held" && state.mood !== "fall") return;
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      const maxX = width();
      if (state.mood === "held") {
        // A velocidade vem do próprio arrasto; parado, o balanço volta ao centro.
        state.vx = state.vx * 0.7 + ((state.x - previousX) / Math.max(dt, 0.001)) * 0.3;
        previousX = state.x;
      } else {
        state.vy -= GRAVITY * dt;
        state.x += state.vx * dt;
        state.y += state.vy * dt;
        if (state.x < 0 || state.x > maxX) {
          state.x = clamp(state.x, 0, maxX);
          state.vx = -state.vx * 0.5;
        }
        const maxY = height();
        if (state.y > maxY) {
          state.y = maxY;
          state.vy = -state.vy * 0.5;
        }
        if (state.y <= 0) {
          state.y = 0;
          state.vx = 0;
          state.vy = 0;
          state.tilt = 0;
          state.mood = "land";
          state.until = performance.now() + 450;
          state.next = { mood: "shake", ms: 520 };
          playMascotSound("land");
          return publish();
        }
      }
      // Pendurado pela cabeça, o corpo fica para trás do movimento. Com movimento reduzido, não balança.
      const swing = reduced.matches ? 0 : clamp(state.vx * 0.035, -MAX_TILT, MAX_TILT);
      state.tilt += (swing - state.tilt) * Math.min(1, dt * 12);
      publish();
      frame = requestAnimationFrame(physics);
    };
    const startPhysics = () => {
      const state = walk.current;
      if (reduced.matches && state.mood === "fall") {
        // Sem animação: volta direto para a borda de baixo.
        Object.assign(state, { y: 0, vx: 0, vy: 0, tilt: 0, mood: "idle", until: 0, next: undefined, wait: ticks(2, 4) });
        return publish();
      }
      last = 0;
      previousX = state.x;
      if (!frame) frame = requestAnimationFrame(physics);
    };
    controls.current = { publish, startPhysics, reduced: () => reduced.matches };

    // Uso do app e cursor: só guardam o último valor; o relógio de 100 ms decide o que fazer com eles.
    let lastActivity = performance.now();
    let lastBored = -Infinity;
    let pointer: { x: number; y: number } | null = null;
    const onActivity = () => { lastActivity = performance.now(); };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "mouse") pointer = { x: event.clientX, y: event.clientY };
    };
    window.addEventListener("pointerdown", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    /** Lado do cursor quando ele está perto do mascote, ou nada. */
    const cursorSide = (state: Walk): Facing | null => {
      const rect = area.current?.getBoundingClientRect();
      if (!pointer || !rect) return null;
      const x = rect.left + state.x + SIZE / 2;
      const y = rect.bottom - state.y - SIZE / 2;
      if (Math.hypot(pointer.x - x, pointer.y - y) > WATCH_RADIUS) return null;
      return pointer.x < x ? "left" : "right";
    };
    /** Boceja e depois dorme por `ms`; com movimento reduzido, dorme direto. */
    const fallAsleep = (state: Walk, ms: number) => {
      if (reduced.matches) {
        state.mood = "sleep";
        state.wait = Math.round(ms / TICK);
        return;
      }
      state.mood = "yawn";
      state.until = performance.now() + YAWN_MS;
      state.next = { mood: "sleep", ms };
    };

    const step = () => {
      if (document.hidden) return;
      const state = walk.current;
      if (state.mood === "held" || state.mood === "fall") return;
      const max = width();
      state.x = Math.min(state.x, max);
      state.y = Math.min(state.y, height());
      if (state.until) {
        if (performance.now() < state.until) return publish();
        const next = state.next;
        state.next = undefined;
        if (next?.mood === "sleep") {
          // O sono que vem do bocejo dura pela espera do passeio, como um cochilo comum.
          state.until = 0;
          state.mood = "sleep";
          state.wait = Math.round(next.ms / TICK);
          return publish();
        }
        if (next) {
          state.mood = next.mood;
          state.until = performance.now() + next.ms;
          return publish();
        }
        state.until = 0;
        state.mood = "look";
        faceCenter(state);
        state.wait = ticks(1, 3);
        return publish();
      }
      if (night()) {
        if (state.mood !== "sleep") fallAsleep(state, 60_000);
        return publish();
      }
      const side = state.mood === "walk" || state.mood === "sleep" ? null : cursorSide(state);
      if (reduced.matches) {
        state.mood = "idle";
        if (side) state.facing = side;
        return publish();
      }
      const now = performance.now();
      if (state.mood === "idle" && now - lastActivity > BORED_AFTER && now - lastBored > BORED_EVERY) {
        lastBored = now;
        state.mood = "bored";
        state.until = now + BORED_MS;
        state.next = undefined;
        return publish();
      }
      if (state.mood === "walk") {
        const distance = state.target - state.x;
        if (Math.abs(distance) <= state.speed) {
          state.x = state.target;
          state.mood = Math.random() < 0.3 ? "look" : "idle";
          if (state.mood === "look") faceCenter(state);
          state.wait = ticks(2, 6);
        } else {
          state.x += Math.sign(distance) * state.speed;
          state.facing = distance > 0 ? "right" : "left";
          // De vez em quando para no meio do caminho.
          if (Math.random() < 0.015) { state.mood = "idle"; state.wait = ticks(1, 3); }
        }
        return publish();
      }
      if (state.wait > 0) {
        state.wait -= 1;
        if (side && (state.mood === "idle" || state.mood === "look")) {
          state.mood = "look";
          state.facing = side;
        } else if (state.mood === "idle" && Math.random() < 0.01) {
          // Parado, às vezes dá uma olhada para o meio da tela.
          state.mood = "look";
          faceCenter(state);
        }
        return publish();
      }
      if (state.mood === "sleep" || Math.random() >= 0.12) {
        state.target = Math.round(between(0, max));
        state.speed = between(1.2, 3);
        state.mood = Math.abs(state.target - state.x) > 4 ? "walk" : "idle";
        state.wait = state.mood === "idle" ? ticks(2, 5) : 0;
      } else {
        fallAsleep(state, between(8, 20) * 1000);
      }
      publish();
    };
    publish();
    // Com a janela oculta ou minimizada, o mascote para por completo: sem timer e sem física.
    let timer = document.hidden ? 0 : window.setInterval(step, TICK);
    const onVisibility = () => {
      window.clearInterval(timer);
      timer = 0;
      if (document.hidden) {
        cancelAnimationFrame(frame);
        frame = 0;
        return;
      }
      timer = window.setInterval(step, TICK);
      // Voltar à janela não conta como tempo parado.
      lastActivity = performance.now();
      if (walk.current.mood === "fall") startPhysics();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const stop = reacts ? onTaskReaction((kind) => {
      const state = walk.current;
      if (state.mood === "held" || state.mood === "fall") return;
      state.mood = kind === "complete" ? "party" : "look";
      faceCenter(state);
      state.until = performance.now() + (kind === "complete" ? 1900 : 1600);
      state.next = undefined;
      publish();
    }) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
      window.removeEventListener("pointermove", onPointerMove);
      window.clearInterval(timer);
      cancelAnimationFrame(frame);
      controls.current = null;
      stop?.();
    };
  }, [reacts, sleeps, timezone]);

  const place = (event: ReactPointerEvent, current: Grab) => {
    const rect = area.current?.getBoundingClientRect();
    if (!rect) return;
    const state = walk.current;
    state.x = clamp(event.clientX - rect.left - current.offsetX, 0, Math.max(0, rect.width - SIZE));
    state.y = clamp(rect.bottom - (event.clientY - current.offsetY + SIZE), 0, Math.max(0, rect.bottom - SIZE));
    const at = performance.now();
    current.trail = [...current.trail.filter((point) => at - point.at <= THROW_WINDOW), { at, x: state.x, y: state.y }];
  };

  const startDrag = (current: Grab) => {
    const state = walk.current;
    current.dragging = true;
    Object.assign(state, { mood: "held", vx: 0, vy: 0, until: 0, next: undefined });
    controls.current?.startPhysics();
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || grab.current) return;
    // Sem seleção de texto nem foco no botão enquanto o mascote é arrastado.
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    const current: Grab = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY,
      offsetX: event.clientX - box.left, offsetY: event.clientY - box.top, dragging: false, trail: [],
    };
    grab.current = current;
    event.currentTarget.setPointerCapture(event.pointerId);
    // Pego no ar, volta a ficar pendurado na hora.
    if (walk.current.mood === "fall") {
      walk.current.tilt = 0;
      startDrag(current);
      place(event, current);
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = grab.current;
    if (!current || current.id !== event.pointerId) return;
    if (!current.dragging) {
      if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < DRAG_START) return;
      startDrag(current);
    }
    place(event, current);
  };

  const release = (event: ReactPointerEvent<HTMLButtonElement>, canceled: boolean) => {
    const current = grab.current;
    if (!current || current.id !== event.pointerId) return;
    grab.current = null;
    const state = walk.current;
    if (current.dragging) {
      const speed = throwSpeed(current.trail, performance.now());
      state.mood = "fall";
      state.vx = clamp(speed.vx, -MAX_THROW, MAX_THROW) * 0.6;
      state.vy = clamp(speed.vy, -MAX_TOSS, MAX_TOSS) * 0.6;
      controls.current?.startPhysics();
      return;
    }
    if (canceled) return;
    // Um toque: cutucada. Vários seguidos: fica tonto.
    const now = performance.now();
    taps.current = [...taps.current.filter((at) => now - at < DIZZY_WINDOW), now];
    const dizzy = taps.current.length >= DIZZY_TAPS;
    if (dizzy) taps.current = [];
    state.mood = dizzy ? "dizzy" : "poke";
    state.until = now + (dizzy ? 1900 : 750);
    state.next = dizzy ? { mood: "shake", ms: 520 } : undefined;
    state.wait = 0;
    playMascotSound("poke");
    controls.current?.publish();
  };

  return (
    <div ref={area} className="mascot-walk" aria-hidden="true">
      <div ref={pos} className="mascot-pos">
        <button
          type="button"
          className="mascot-grab"
          tabIndex={-1}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => release(event, false)}
          onPointerCancel={(event) => release(event, true)}
          onLostPointerCapture={(event) => release(event, true)}
          onContextMenu={(event) => event.preventDefault()}
        >
          <MascotFigure species={species} mood={shown.mood} facing={shown.facing} size={SIZE} />
        </button>
      </div>
    </div>
  );
}
