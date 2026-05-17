package main

import (
  "net/http"
  "github.com/gin-gonic/gin"
)

func RegisterRoutes(r *gin.Engine) {
  r.GET("/users/:id", func(c *gin.Context) {
    c.JSON(http.StatusOK, gin.H{"status": "ok"})
  })
  r.POST("/users", func(c *gin.Context) {
    c.JSON(http.StatusOK, gin.H{"status": "ok"})
  })
}

func main() {}
