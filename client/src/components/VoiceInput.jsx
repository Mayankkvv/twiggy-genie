import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export default function VoiceInput({ disabled, onTranscript }) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(null);
  useEffect(() => () => {
    if (active.current) {
      active.current.onresult = active.current.onend = active.current.onerror = null;
      active.current.abort();
    }
  }, []);
  if (!Recognition) return null;
  function toggle() {
    if (listening) return active.current?.stop();
    setError('');
    window.speechSynthesis?.cancel();
    const recognition = new Recognition();
    active.current = recognition;
    recognition.lang = 'en-IN';
    recognition.onresult = e => onTranscript(e.results[0][0].transcript);
    recognition.onerror = () => setError('Couldn’t hear you. Check microphone access or type your message.');
    recognition.onend = () => setListening(false);
    try {
      recognition.start();
      setListening(true);
    } catch {
      setError('Voice input unavailable. Type your message instead.');
    }
  }
  return <>
    {error && <span role="status" className="absolute bottom-full bg-white text-xs p-2 text-slate-700 rounded-xl">{error}</span>}
    <button type="button" disabled={disabled} onClick={toggle} aria-pressed={listening}
      aria-label={listening ? 'Stop listening' : 'Dictate message'} title="Dictate, review, then send"
      className="p-1 cursor-pointer text-slate-600 aria-pressed:text-orange-600">
      {listening ? <Square size={15} /> : <Mic size={16} />}
    </button>
  </>;
}
