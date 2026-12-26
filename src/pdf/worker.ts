// Hintergrundprozess von pdf.js, ebenfalls ohne Zugang zu fremden Servern.
import '../netzsperre.ts';
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
