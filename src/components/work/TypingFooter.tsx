import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

export const TypingFooter = () => {
  const fullText = "This is a curated list of work highlights. Full case studies can be shared upon request.";
  const [displayedText, setDisplayedText] = useState("");
  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    // Initial cursor blink for 1.5 seconds before typing starts
    if (currentIndex === 0 && displayedText === "") {
      timer = setTimeout(() => {
        setCurrentIndex(1);
        setDisplayedText(fullText[0]);
      }, 1500);
      return () => clearTimeout(timer);
    }

    // After typing completes, show cursor blinking for 5 seconds then reset
    if (currentIndex === fullText.length) {
      timer = setTimeout(() => {
        // Reset everything
        setDisplayedText("");
        setCurrentIndex(0);
      }, 5000);
      return () => clearTimeout(timer);
    }

    // Type out characters
    if (currentIndex > 0 && currentIndex < fullText.length) {
      // Check if the character that was just typed is a period
      const justTypedPeriod = fullText[currentIndex - 1] === '.';
      // Pause briefly after each period (500ms), otherwise normal typing speed (50ms)
      const delay = justTypedPeriod ? 500 : 50;
      timer = setTimeout(() => {
        setDisplayedText(fullText.slice(0, currentIndex + 1));
        setCurrentIndex(currentIndex + 1);
      }, delay);
      return () => clearTimeout(timer);
    }
  }, [currentIndex, displayedText, fullText]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: 0.5 }}
      className="mt-12"
    >
      <p className="type-row" style={{ color: 'var(--brand)', minHeight: '60px' /* room for two lines on phones */ }}>
        {displayedText}
        <span 
          style={{
            animation: 'cursorBlink 0.8s step-end infinite'
          }}
        >|</span>
      </p>
    </motion.div>
  );
};
