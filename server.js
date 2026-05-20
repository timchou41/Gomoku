const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);

// 讓伺服器可以讀取同資料夾下的 index.html
app.use(express.static(__dirname));

const BOARD_SIZE = 16;
const WIN_LENGTH = 5;

let currentTurn = 'black'; // 黑子先下
let winner = null;
let resetTimer = null;
const playerSockets = {
    black: null,
    white: null
};

function createEmptyBoard() {
    return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(null));
}

let board = createEmptyBoard();

function inBounds(x, y) {
    return x >= 0 && x < BOARD_SIZE && y >= 0 && y < BOARD_SIZE;
}

function countInDirection(x, y, dx, dy, color) {
    let count = 0;
    let nextX = x + dx;
    let nextY = y + dy;

    while (inBounds(nextX, nextY) && board[nextY][nextX] === color) {
        count += 1;
        nextX += dx;
        nextY += dy;
    }

    return count;
}

function checkWinner(x, y, color) {
    const directions = [
        [1, 0],
        [0, 1],
        [1, 1],
        [1, -1]
    ];

    return directions.some(([dx, dy]) => {
        const total = 1 + countInDirection(x, y, dx, dy, color) + countInDirection(x, y, -dx, -dy, color);
        return total >= WIN_LENGTH;
    });
}

function getState(message = '') {
    return {
        board,
        currentTurn,
        winner,
        gameOver: Boolean(winner),
        message
    };
}

function broadcastState(message = '') {
    io.emit('state', getState(message));
}

function resetGame(message = '新的一局開始了') {
    board = createEmptyBoard();
    currentTurn = 'black';
    winner = null;
    if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
    }
    broadcastState(message);
}

function assignRole(socket) {
    if (!playerSockets.black) {
        playerSockets.black = socket.id;
        return 'black';
    }

    if (!playerSockets.white) {
        playerSockets.white = socket.id;
        return 'white';
    }

    return 'viewer';
}

function releaseRole(socketId) {
    if (playerSockets.black === socketId) {
        playerSockets.black = null;
    }

    if (playerSockets.white === socketId) {
        playerSockets.white = null;
    }
}

io.on('connection', (socket) => {
    console.log('有新玩家連線了！');
    const role = assignRole(socket);

    socket.emit('welcome', {
        role,
        ...getState(role === 'viewer' ? '目前沒有空位，已進入觀戰模式' : '已連線成功')
    });

    // 玩家落子事件
    socket.on('play', (data) => {
        if (role === 'viewer') {
            socket.emit('moveRejected', { reason: '目前是觀戰模式，沒有落子權限' });
            return;
        }

        if (winner) {
            socket.emit('moveRejected', { reason: '這盤已經結束，請等待新局' });
            return;
        }

        if (role !== currentTurn) {
            socket.emit('moveRejected', { reason: `現在輪到 ${currentTurn === 'black' ? '黑子' : '白子'}` });
            return;
        }

        const x = Number(data.x);
        const y = Number(data.y);

        if (!Number.isInteger(x) || !Number.isInteger(y) || !inBounds(x, y)) {
            socket.emit('moveRejected', { reason: '座標超出棋盤範圍' });
            return;
        }

        if (board[y][x]) {
            socket.emit('moveRejected', { reason: '這個位置已經有棋子了' });
            return;
        }

        board[y][x] = role;

        if (checkWinner(x, y, role)) {
            winner = role;
            broadcastState(`${role === 'black' ? '黑子' : '白子'}獲勝！3 秒後自動開新局`);
            resetTimer = setTimeout(() => {
                resetGame();
            }, 3000);
            return;
        }

        currentTurn = currentTurn === 'black' ? 'white' : 'black';
        broadcastState();
    });

    socket.on('resetGame', () => {
        if (role === 'viewer') {
            socket.emit('moveRejected', { reason: '觀戰者不能重設棋盤' });
            return;
        }

        resetGame('棋盤已重新開始');
    });

    socket.on('disconnect', () => {
        console.log('玩家斷線了');
        releaseRole(socket.id);
    });
});

const PORT = process.env.PORT || 3000;

http.listen(PORT, () => {
    console.log(`五子棋伺服器已經啟動，跑在 port ${PORT}`);
});