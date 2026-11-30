// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IERC20Minimal {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

/// @title ThesisAMM — constant-product AMM (x*y=k) untuk pair wHSK/mUSDT
/// @notice Fee swap 0,3%. LP share dicatat internal (bukan token ERC20).
/// @dev Ditulis dari nol untuk HSK Chain Horizon Hackathon, Track 1 AI Agent Trading.
contract ThesisAMM {
    IERC20Minimal public immutable token0; // wHSK
    IERC20Minimal public immutable token1; // mUSDT

    uint256 public reserve0;
    uint256 public reserve1;
    uint256 public totalShares;
    mapping(address => uint256) public sharesOf;

    uint256 public constant FEE_NUMERATOR = 997; // 0,3% fee
    uint256 public constant FEE_DENOMINATOR = 1000;
    uint256 private constant MINIMUM_LIQUIDITY = 1000;

    event LiquidityAdded(address indexed provider, uint256 amount0, uint256 amount1, uint256 shares);
    event LiquidityRemoved(address indexed provider, uint256 amount0, uint256 amount1, uint256 shares);
    event Swap(address indexed trader, address indexed tokenIn, uint256 amountIn, uint256 amountOut);

    constructor(address _token0, address _token1) {
        require(_token0 != _token1, "identical tokens");
        require(_token0 != address(0) && _token1 != address(0), "zero token");
        token0 = IERC20Minimal(_token0);
        token1 = IERC20Minimal(_token1);
    }

    function getReserves() external view returns (uint256 _reserve0, uint256 _reserve1) {
        return (reserve0, reserve1);
    }

    /// @notice Harga spot token0 dalam token1, diskala 1e18 (mUSDT per wHSK).
    function getSpotPrice() external view returns (uint256) {
        require(reserve0 > 0 && reserve1 > 0, "empty pool");
        return (reserve1 * 1e18) / reserve0;
    }

    /// @notice Harga spot token1 dalam token0, diskala 1e18 (wHSK per mUSDT).
    function getSpotPriceInverse() external view returns (uint256) {
        require(reserve0 > 0 && reserve1 > 0, "empty pool");
        return (reserve0 * 1e18) / reserve1;
    }

    /// @notice Output swap constant-product dengan fee 0,3% (pure, untuk kuotasi).
    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut)
        public
        pure
        returns (uint256 amountOut)
    {
        require(amountIn > 0, "zero input");
        require(reserveIn > 0 && reserveOut > 0, "empty reserves");
        uint256 amountInWithFee = amountIn * FEE_NUMERATOR;
        uint256 numerator = amountInWithFee * reserveOut;
        uint256 denominator = (reserveIn * FEE_DENOMINATOR) + amountInWithFee;
        amountOut = numerator / denominator;
    }

    function addLiquidity(uint256 amount0, uint256 amount1) external returns (uint256 shares) {
        require(amount0 > 0 && amount1 > 0, "zero amount");
        if (totalShares == 0) {
            shares = _sqrt(amount0 * amount1) - MINIMUM_LIQUIDITY;
            totalShares = MINIMUM_LIQUIDITY; // dikunci selamanya (anti rounding attack)
        } else {
            uint256 shares0 = (amount0 * totalShares) / reserve0;
            uint256 shares1 = (amount1 * totalShares) / reserve1;
            shares = shares0 < shares1 ? shares0 : shares1;
        }
        require(shares > 0, "zero shares");
        require(token0.transferFrom(msg.sender, address(this), amount0), "t0 transfer failed");
        require(token1.transferFrom(msg.sender, address(this), amount1), "t1 transfer failed");
        reserve0 += amount0;
        reserve1 += amount1;
        totalShares += shares;
        sharesOf[msg.sender] += shares;
        emit LiquidityAdded(msg.sender, amount0, amount1, shares);
    }

    function removeLiquidity(uint256 shares) external returns (uint256 amount0, uint256 amount1) {
        require(shares > 0 && sharesOf[msg.sender] >= shares, "insufficient shares");
        amount0 = (shares * reserve0) / totalShares;
        amount1 = (shares * reserve1) / totalShares;
        require(amount0 > 0 && amount1 > 0, "zero output");
        sharesOf[msg.sender] -= shares;
        totalShares -= shares;
        reserve0 -= amount0;
        reserve1 -= amount1;
        require(token0.transfer(msg.sender, amount0), "t0 transfer failed");
        require(token1.transfer(msg.sender, amount1), "t1 transfer failed");
        emit LiquidityRemoved(msg.sender, amount0, amount1, shares);
    }

    /// @notice Swap tokenIn -> token lain di pair. tokenIn harus token0 atau token1.
    function swap(address tokenIn, uint256 amountIn, uint256 minAmountOut)
        external
        returns (uint256 amountOut)
    {
        require(amountIn > 0, "zero input");
        require(tokenIn == address(token0) || tokenIn == address(token1), "unknown token");
        bool zeroForOne = tokenIn == address(token0);
        (uint256 reserveIn, uint256 reserveOut) = zeroForOne
            ? (reserve0, reserve1)
            : (reserve1, reserve0);
        amountOut = getAmountOut(amountIn, reserveIn, reserveOut);
        require(amountOut >= minAmountOut, "slippage");
        require(amountOut < reserveOut, "insufficient liquidity");
        IERC20Minimal inToken = zeroForOne ? token0 : token1;
        IERC20Minimal outToken = zeroForOne ? token1 : token0;
        require(inToken.transferFrom(msg.sender, address(this), amountIn), "in transfer failed");
        if (zeroForOne) {
            reserve0 += amountIn;
            reserve1 -= amountOut;
        } else {
            reserve1 += amountIn;
            reserve0 -= amountOut;
        }
        require(outToken.transfer(msg.sender, amountOut), "out transfer failed");
        emit Swap(msg.sender, tokenIn, amountIn, amountOut);
    }

    function _sqrt(uint256 y) internal pure returns (uint256 z) {
        if (y > 3) {
            z = y;
            uint256 x = y / 2 + 1;
            while (x < z) {
                z = x;
                x = (y / x + x) / 2;
            }
        } else if (y != 0) {
            z = 1;
        }
    }
}
