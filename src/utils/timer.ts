export function startCountdown(duration: number, onTick: (timeLeft: number) => void, onComplete: () => void) {
    let timer: NodeJS.Timeout | null = null;
    let timeLeft = duration;

    const tick = () => {
        if (timeLeft > 0) {
            onTick(timeLeft);
            timeLeft--;
        } else {
            onComplete();
            clearInterval(timer!);
        }
    };

    timer = setInterval(tick, 1000);
    return () => clearInterval(timer!);
}

export function formatTime(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}