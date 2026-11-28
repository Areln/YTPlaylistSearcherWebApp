using Microsoft.EntityFrameworkCore;
using System.Runtime.CompilerServices;
using YTPlaylistSearcherWebApp.Data;
using YTPlaylistSearcherWebApp.DTOs;
using YTPlaylistSearcherWebApp.Models;
using YTPlaylistSearcherWebApp.Services;

namespace YTPlaylistSearcherWebApp.Repositories
{
    public class LoginRepository : ILoginRepository
    {

        public LoginRepository()
        {

        }

        public async Task<User> AddAccount(YTPSContext context, User user)
        {
            await context.AddAsync(user);

            return user;
        }

        public async Task<User> GetUserByUserNameThenEmail(YTPSContext context, LoginModel loginData)
        {
            var user = context.Users
                .Include(x => x.AuthenticationNavigation)
                .Include(x => x.AccountStatusNavigation)
                .Include(x => x.RoleNavigation)
                .ThenInclude(x => x.Rolepolicies)
                .Where(x => x.UserName == loginData.UserName || x.UserName == loginData.Email || x.Email == loginData.UserName)
                .FirstOrDefault();

            return user;
        }

        public Task SaveSession(YTPSContext context, int userId, string sessionHash, DateTime expires)
        {
            var auth = context.Users
                .Include(x => x.AuthenticationNavigation)
                .Where(x => x.Id == userId)
                .Select(x => x.AuthenticationNavigation)
                .FirstOrDefault();

            if (auth != null)
            {
                auth.RefreshDate = expires;
                auth.RefreshToken = sessionHash;
            }

            return Task.CompletedTask;
        }
    }

    public interface ILoginRepository
    {
        Task<User> AddAccount(YTPSContext context, User user);
        Task<User> GetUserByUserNameThenEmail(YTPSContext context, LoginModel loginData);
        Task SaveSession(YTPSContext context, int userId, string sessionHash, DateTime expires);
    }
}
