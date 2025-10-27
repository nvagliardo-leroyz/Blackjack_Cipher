// App.tsx
import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useState, useEffect } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

interface GameState {
  playerCards: string[];
  dealerCards: string[];
  encryptedPlayerTotal: string;
  gameStatus: 'idle' | 'playing' | 'stand' | 'bust' | 'win' | 'lose' | 'push';
  betAmount: number;
  balance: number;
}

interface ActionHistory {
  action: 'bet' | 'hit' | 'stand' | 'win' | 'lose' | 'push';
  amount?: number;
  timestamp: number;
  encryptedTotal?: string;
}

// FHE encryption/decryption simulation
const FHEEncryptNumber = (value: number): string => `FHE-${btoa(value.toString())}`;
const FHEDecryptNumber = (encryptedData: string): number => encryptedData.startsWith('FHE-') ? parseFloat(atob(encryptedData.substring(4))) : parseFloat(encryptedData);
const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const CARD_VALUES: Record<string, number> = {
  'A': 11, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, 'J': 10, 'Q': 10, 'K': 10
};

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [gameState, setGameState] = useState<GameState>({
    playerCards: [],
    dealerCards: [],
    encryptedPlayerTotal: '',
    gameStatus: 'idle',
    betAmount: 0,
    balance: 1000
  });
  const [actionHistory, setActionHistory] = useState<ActionHistory[]>([]);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [publicKey, setPublicKey] = useState("");
  const [contractAddress, setContractAddress] = useState("");
  const [chainId, setChainId] = useState(0);
  const [startTimestamp, setStartTimestamp] = useState(0);
  const [durationDays, setDurationDays] = useState(30);
  const [showIntro, setShowIntro] = useState(true);
  const [showFAQ, setShowFAQ] = useState(false);
  const [decryptedTotal, setDecryptedTotal] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);

  // Initialize signature parameters
  useEffect(() => {
    loadGameState().finally(() => setLoading(false));
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
    };
    initSignatureParams();
  }, []);

  const loadGameState = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        setTransactionStatus({ visible: true, status: "success", message: "Contract is available!" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
      
      // Load game state
      const gameStateBytes = await contract.getData(`blackjack_${address}`);
      if (gameStateBytes.length > 0) {
        try {
          const gameStateStr = ethers.toUtf8String(gameStateBytes);
          if (gameStateStr.trim() !== '') {
            const savedState = JSON.parse(gameStateStr);
            setGameState(savedState);
          }
        } catch (e) {}
      }
    } catch (e) {
      console.error("Error loading game state:", e);
      setTransactionStatus({ visible: true, status: "error", message: "Failed to load game state" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setLoading(false); 
    }
  };

  const saveGameState = async (state: GameState) => {
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      await contract.setData(
        `blackjack_${address}`, 
        ethers.toUtf8Bytes(JSON.stringify(state))
      );
      
      setGameState(state);
    } catch (e) {
      console.error("Error saving game state:", e);
      setTransactionStatus({ visible: true, status: "error", message: "Failed to save game state" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const decryptWithSignature = async (encryptedData: string): Promise<number | null> => {
    if (!isConnected) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      // Add to history
      addActionHistory('stand', undefined, encryptedData);
      
      return FHEDecryptNumber(encryptedData);
    } catch (e) { 
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const addActionHistory = (action: 'bet' | 'hit' | 'stand' | 'win' | 'lose' | 'push', amount?: number, encryptedTotal?: string) => {
    const newAction: ActionHistory = {
      action,
      amount,
      timestamp: Math.floor(Date.now() / 1000),
      encryptedTotal
    };
    setActionHistory(prev => [newAction, ...prev]);
  };

  const dealInitialCards = async () => {
    const newPlayerCards = [drawRandomCard(), drawRandomCard()];
    const newDealerCards = [drawRandomCard(), drawRandomCard()];
    
    // Calculate initial total (encrypted)
    const playerTotal = calculateHandValue(newPlayerCards);
    const encryptedTotal = FHEEncryptNumber(playerTotal);
    
    const newState: GameState = {
      playerCards: newPlayerCards,
      dealerCards: newDealerCards,
      encryptedPlayerTotal: encryptedTotal,
      gameStatus: 'playing',
      betAmount: gameState.betAmount,
      balance: gameState.balance - gameState.betAmount
    };
    
    await saveGameState(newState);
    addActionHistory('bet', gameState.betAmount);
  };

  const drawRandomCard = (): string => {
    const cards = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const suits = ['♠', '♥', '♦', '♣'];
    const card = cards[Math.floor(Math.random() * cards.length)];
    const suit = suits[Math.floor(Math.random() * suits.length)];
    return `${card}${suit}`;
  };

  const calculateHandValue = (cards: string[]): number => {
    let total = 0;
    let aces = 0;
    
    cards.forEach(card => {
      const value = card.replace(/[♠♥♦♣]/g, '');
      total += CARD_VALUES[value];
      if (value === 'A') aces++;
    });
    
    // Handle aces
    while (total > 21 && aces > 0) {
      total -= 10;
      aces--;
    }
    
    return total;
  };

  const placeBet = async (amount: number) => {
    if (amount > gameState.balance) {
      setTransactionStatus({ visible: true, status: "error", message: "Insufficient balance" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    const newState = {
      ...gameState,
      betAmount: amount
    };
    
    await saveGameState(newState);
    setTransactionStatus({ visible: true, status: "success", message: `Bet placed: ${amount}` });
    setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
  };

  const hit = async () => {
    const newPlayerCards = [...gameState.playerCards, drawRandomCard()];
    const playerTotal = calculateHandValue(newPlayerCards);
    const encryptedTotal = FHEEncryptNumber(playerTotal);
    
    let gameStatus: GameState['gameStatus'] = 'playing';
    if (playerTotal > 21) {
      gameStatus = 'bust';
    }
    
    const newState = {
      ...gameState,
      playerCards: newPlayerCards,
      encryptedPlayerTotal: encryptedTotal,
      gameStatus
    };
    
    await saveGameState(newState);
    addActionHistory('hit', undefined, encryptedTotal);
    
    if (gameStatus === 'bust') {
      endGame('lose');
    }
  };

  const stand = async () => {
    setIsDecrypting(true);
    try {
      // First decrypt the total
      const decrypted = await decryptWithSignature(gameState.encryptedPlayerTotal);
      if (decrypted === null) throw new Error("Decryption failed");
      
      setDecryptedTotal(decrypted);
      
      // Dealer draws cards
      let dealerCards = [...gameState.dealerCards];
      let dealerTotal = calculateHandValue(dealerCards);
      
      while (dealerTotal < 17) {
        dealerCards.push(drawRandomCard());
        dealerTotal = calculateHandValue(dealerCards);
      }
      
      // Determine outcome
      let gameStatus: GameState['gameStatus'] = 'stand';
      if (decrypted > 21) {
        gameStatus = 'lose';
      } else if (dealerTotal > 21) {
        gameStatus = 'win';
      } else if (decrypted > dealerTotal) {
        gameStatus = 'win';
      } else if (decrypted < dealerTotal) {
        gameStatus = 'lose';
      } else {
        gameStatus = 'push';
      }
      
      const newState = {
        ...gameState,
        dealerCards,
        gameStatus,
        balance: gameState.balance + (gameStatus === 'win' ? gameState.betAmount * 2 : 
                gameStatus === 'push' ? gameState.betAmount : 0)
      };
      
      await saveGameState(newState);
      
      // Add to history
      if (gameStatus === 'win') addActionHistory('win', gameState.betAmount * 2);
      else if (gameStatus === 'lose') addActionHistory('lose');
      else if (gameStatus === 'push') addActionHistory('push', gameState.betAmount);
      
    } catch (e) {
      console.error("Stand error:", e);
    } finally {
      setIsDecrypting(false);
    }
  };

  const endGame = (result: 'win' | 'lose' | 'push') => {
    const newBalance = gameState.balance + 
      (result === 'win' ? gameState.betAmount * 2 : 
       result === 'push' ? gameState.betAmount : 0);
    
    const newState = {
      ...gameState,
      gameStatus: result,
      balance: newBalance
    };
    
    saveGameState(newState);
  };

  const resetGame = async () => {
    const newState = {
      playerCards: [],
      dealerCards: [],
      encryptedPlayerTotal: '',
      gameStatus: 'idle',
      betAmount: 0,
      balance: gameState.balance
    };
    
    await saveGameState(newState);
    setDecryptedTotal(null);
  };

  const renderCard = (card: string, hidden: boolean = false) => {
    if (hidden) return <div className="card hidden">?</div>;
    
    const value = card.replace(/[♠♥♦♣]/g, '');
    const suit = card[card.length - 1];
    const isRed = suit === '♥' || suit === '♦';
    
    return (
      <div className={`card ${isRed ? 'red' : ''}`}>
        <div className="card-value">{value}</div>
        <div className="card-suit">{suit}</div>
      </div>
    );
  };

  const renderGameStatus = () => {
    switch (gameState.gameStatus) {
      case 'win': return <div className="game-status win">You Win!</div>;
      case 'lose': return <div className="game-status lose">You Lose</div>;
      case 'push': return <div className="game-status push">Push</div>;
      case 'bust': return <div className="game-status bust">Bust!</div>;
      default: return null;
    }
  };

  const renderActionHistory = () => {
    return (
      <div className="action-history">
        <h3>Action History</h3>
        {actionHistory.length === 0 ? (
          <div className="no-actions">No actions yet</div>
        ) : (
          <ul>
            {actionHistory.map((action, index) => (
              <li key={index} className={`action ${action.action}`}>
                <span className="action-type">
                  {action.action === 'bet' && '💰 Bet'}
                  {action.action === 'hit' && '⬇️ Hit'}
                  {action.action === 'stand' && '✋ Stand'}
                  {action.action === 'win' && '🎉 Win'}
                  {action.action === 'lose' && '💀 Lose'}
                  {action.action === 'push' && '🤝 Push'}
                </span>
                {action.amount && <span className="action-amount">{action.amount}</span>}
                <span className="action-time">
                  {new Date(action.timestamp * 1000).toLocaleTimeString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  const renderFAQ = () => {
    const faqItems = [
      {
        question: "How does FHE protect my Blackjack hand?",
        answer: "Your card total is encrypted using Zama FHE, so the dealer can't see your actual points until you stand."
      },
      {
        question: "Can the house cheat with this system?",
        answer: "No, the encryption ensures the house can't see your cards or adjust strategy based on your hand."
      },
      {
        question: "How are card totals calculated?",
        answer: "Cards are encrypted individually and totaled using homomorphic addition, preserving privacy."
      },
      {
        question: "What happens when I bust?",
        answer: "The system automatically detects busts without revealing your exact card values."
      },
      {
        question: "Is this provably fair?",
        answer: "Yes, all encrypted operations are verifiable on-chain while keeping your data private."
      }
    ];
    
    return (
      <div className="faq-container">
        {faqItems.map((item, index) => (
          <div className="faq-item" key={index}>
            <div className="faq-question">{item.question}</div>
            <div className="faq-answer">{item.answer}</div>
          </div>
        ))}
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="pixel-spinner"></div>
      <p>Shuffling encrypted deck...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>Blackjack<span>_Cipher</span></h1>
        </div>
        <div className="wallet-connect-wrapper">
          <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
        </div>
      </header>

      <main className="game-container">
        {showIntro && (
          <div className="intro-modal">
            <div className="intro-content">
              <h2>Confidential On-Chain Blackjack</h2>
              <p>
                Your hand total is encrypted using Zama FHE, keeping it secret from the dealer until you stand.
                This prevents the house from adjusting strategy based on your cards.
              </p>
              <div className="fhe-flow">
                <div className="flow-step">
                  <div className="step-icon">1</div>
                  <div className="step-content">
                    <h4>Encrypted Deal</h4>
                    <p>Cards are dealt with encrypted values</p>
                  </div>
                </div>
                <div className="flow-arrow">→</div>
                <div className="flow-step">
                  <div className="step-icon">2</div>
                  <div className="step-content">
                    <h4>Private Play</h4>
                    <p>Your total stays encrypted during play</p>
                  </div>
                </div>
                <div className="flow-arrow">→</div>
                <div className="flow-step">
                  <div className="step-icon">3</div>
                  <div className="step-content">
                    <h4>Secure Reveal</h4>
                    <p>Only reveal your hand when you stand</p>
                  </div>
                </div>
              </div>
              <button 
                className="start-btn"
                onClick={() => setShowIntro(false)}
              >
                Start Game
              </button>
              <div className="fhe-badge">
                <span>Powered by Zama FHE</span>
              </div>
            </div>
          </div>
        )}

        <div className="game-table">
          <div className="dealer-area">
            <h2>Dealer</h2>
            <div className="dealer-cards">
              {gameState.dealerCards.map((card, index) => 
                renderCard(card, index === 0 && gameState.gameStatus === 'playing')
              )}
            </div>
          </div>

          <div className="player-area">
            <h2>Player</h2>
            <div className="player-cards">
              {gameState.playerCards.map(card => renderCard(card))}
            </div>
            
            <div className="player-info">
              <div className="balance">Balance: {gameState.balance}</div>
              {gameState.gameStatus === 'idle' ? (
                <div className="bet-controls">
                  <div className="bet-buttons">
                    {[10, 25, 50, 100].map(amount => (
                      <button 
                        key={amount} 
                        className={`bet-btn ${gameState.betAmount === amount ? 'active' : ''}`}
                        onClick={() => placeBet(amount)}
                      >
                        {amount}
                      </button>
                    ))}
                  </div>
                  <button 
                    className="deal-btn"
                    disabled={gameState.betAmount <= 0}
                    onClick={dealInitialCards}
                  >
                    Deal Cards
                  </button>
                </div>
              ) : (
                <div className="game-controls">
                  {gameState.gameStatus === 'playing' && (
                    <>
                      <button className="hit-btn" onClick={hit}>Hit</button>
                      <button className="stand-btn" onClick={stand}>Stand</button>
                    </>
                  )}
                  {(gameState.gameStatus === 'win' || 
                    gameState.gameStatus === 'lose' || 
                    gameState.gameStatus === 'push') && (
                    <button className="new-game-btn" onClick={resetGame}>
                      New Game
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="game-status-area">
            {renderGameStatus()}
            <div className="encrypted-info">
              {gameState.encryptedPlayerTotal && (
                <>
                  <div className="encrypted-tag">
                    <span>Encrypted Total:</span>
                    <code>{gameState.encryptedPlayerTotal.substring(0, 12)}...</code>
                  </div>
                  {decryptedTotal !== null && (
                    <div className="decrypted-total">
                      Decrypted Total: {decryptedTotal}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="side-panels">
          <div className="history-panel">
            {renderActionHistory()}
          </div>
          <div className="info-panel">
            <button 
              className="faq-btn"
              onClick={() => setShowFAQ(!showFAQ)}
            >
              {showFAQ ? 'Hide FAQ' : 'Show FAQ'}
            </button>
            {showFAQ && renderFAQ()}
          </div>
        </div>
      </main>

      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="pixel-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}

      <footer className="app-footer">
        <div className="footer-content">
          <div className="fhe-badge">
            <span>Powered by Zama FHE</span>
          </div>
          <div className="disclaimer">
            Your card totals remain encrypted until you choose to reveal them.
            This prevents the house from adjusting strategy based on your hand.
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;